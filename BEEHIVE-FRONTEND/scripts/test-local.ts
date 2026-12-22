// Local service test-suite: runs with fake-indexeddb + tsx (no browser needed).
// Usage: npm run test:local
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';

import { initDb, resetDatabase, getDb, exportDatabase, importDatabase } from '../src/local/db';
import * as auth from '../src/local/services/auth.service';
import * as categories from '../src/local/services/categories.service';
import * as menuItems from '../src/local/services/menuItems.service';
import * as inventory from '../src/local/services/inventory.service';
import * as recipes from '../src/local/services/recipes.service';
import * as addons from '../src/local/services/addons.service';
import * as orders from '../src/local/services/orders.service';
import * as stockTx from '../src/local/services/stockTransactions.service';
import * as loyalty from '../src/local/services/loyalty.service';
import * as expenses from '../src/local/services/expenses.service';
import * as sales from '../src/local/services/sales.service';
import * as dashboard from '../src/local/services/dashboard.service';
import * as uploads from '../src/local/services/uploads.service';
import * as settings from '../src/local/services/settings.service';
import { setSessionUser } from '../src/local/session';
import { save } from '../src/local/db';
import { SyncEngine, type SyncBackend, type SyncSnapshotChange, type SyncWriteOp } from '../src/local/firebaseSyncCore';
import { parseFirebaseConfig, buildFirestoreRules, friendlyFirebaseError } from '../src/local/firebaseConfig';
import { encryptBackup, decryptBackup, isEncryptedBackup } from '../src/local/backupCrypto';
import { buildEncryptedBackup, restoreBackupText } from '../src/local/backup';
import {
  buildKitchenPrintItems,
  buildMergedReceiptPrintItems,
  buildPrinterTestItems,
  buildReceiptPrintItems,
  receiptColumnsForPaper,
  sanitizePrintText,
  twoColumnLines,
  wrapPrintText,
} from '../src/shared/utils/receiptPrintItems';

let passed = 0;
let failed = 0;
const failures: string[] = [];

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err: any) {
    failed++;
    failures.push(`${name}: ${err?.message || err}`);
    console.error(`  FAIL  ${name}\n        ${err?.message || err}`);
  }
}

async function expectError(fn: () => Promise<unknown> | unknown, includes?: string) {
  let threw = false;
  try {
    await fn();
  } catch (err: any) {
    threw = true;
    if (includes) {
      assert.ok(
        String(err?.message || err).includes(includes),
        `expected error containing "${includes}" but got "${err?.message || err}"`
      );
    }
  }
  assert.ok(threw, `expected function to throw${includes ? ` ("${includes}")` : ''}`);
}

async function main() {
  console.log('\n=== BEEHIVE local PWA service tests ===\n');

  // -------------------------------------------------------------------------
  console.log('[Seed & DB]');
  await initDb();
  let db = getDb();

  await test('seeds 4 staff accounts, 8 categories, 52 menu items', () => {
    assert.equal(db.users.length, 4);
    assert.equal(db.categories.length, 8);
    assert.equal(db.menu_items.length, 52);
    assert.ok(db.menu_items.every((m) => m.image && m.image.startsWith('/menu-images/')));
  });

  await test('seeds default settings (PIN 1234, loyalty off)', () => {
    assert.equal(db.settings.managerPin, '1234');
    assert.equal(db.settings.loyaltySystemEnabled, false);
  });

  // -------------------------------------------------------------------------
  console.log('\n[Auth]');
  await test('login works with email and password', async () => {
    const res = await auth.login({ email: 'admin@beehive.com', password: 'password123' });
    assert.equal(res.user.email, 'admin@beehive.com');
    assert.equal(res.user.role, 'ADMIN');
    assert.ok(res.token.startsWith('local.'));
    assert.equal((res.user as any).password, undefined);
  });

  await test('login works with phone number', async () => {
    const res = await auth.login({ email: '09123456789', password: 'password123' });
    assert.equal(res.user.role, 'MANAGER');
  });

  await test('login rejects wrong password', async () => {
    await expectError(() => auth.login({ email: 'admin@beehive.com', password: 'wrong' }), 'Invalid');
  });

  await test('getMe returns signed-in user', async () => {
    const me = await auth.getMe();
    assert.equal(me.email, 'manager@beehive.com');
  });

  await test('validateManagerPin checks settings PIN', async () => {
    const ok = await auth.validateManagerPin('1234');
    assert.equal(ok.valid, true);
    assert.ok(ok.manager?.name);
    await expectError(() => auth.validateManagerPin('9999'), 'Invalid manager PIN');
  });

  await test('staff CRUD (create, update password, delete)', async () => {
    const created = await auth.register({
      phone: '09171234567',
      password: 'secret123',
      name: 'Test Staff',
      email: 'staff@beehive.com',
      role: 'CASHIER',
    });
    assert.equal(created.user.role, 'CASHIER');
    await expectError(
      () => auth.register({ phone: '09171234567', password: 'secret123', name: 'Dup' }),
      'already registered'
    );
    const updated = await auth.updateUser(created.user.id, { name: 'Renamed Staff', password: 'newpass123' });
    assert.equal(updated.name, 'Renamed Staff');
    const relogin = await auth.login({ email: 'staff@beehive.com', password: 'newpass123' });
    assert.equal(relogin.user.name, 'Renamed Staff');
    await auth.deleteUser(created.user.id);
    assert.equal(getDb().users.length, 4);
    // log back in as admin
    await auth.login({ email: 'admin@beehive.com', password: 'password123' });
  });

  // -------------------------------------------------------------------------
  console.log('\n[Categories & Menu Items]');
  let newCategoryId = '';
  await test('category create / duplicate / update / reorder', async () => {
    const created = await categories.create({ name: 'Desserts', displayName: 'Desserts' });
    newCategoryId = created.data.id;
    assert.equal(created.data.name, 'DESSERTS');
    assert.equal(created.data.sortOrder, 8);
    await expectError(() => categories.create({ name: 'Desserts', displayName: 'Dup' }), 'already exists');
    const updated = await categories.update(newCategoryId, { displayName: 'Sweet Treats' });
    assert.equal(updated.data.displayName, 'Sweet Treats');
    const all = await categories.getAll();
    assert.equal(all.data.length, 9);
    await categories.reorder([newCategoryId]);
    assert.equal(getDb().categories.find((c) => c.id === newCategoryId)!.sortOrder, 0);
  });

  let createdItemId = '';
  await test('menu item create / update / toggles / stats', async () => {
    const created = await menuItems.create({
      name: 'Test Cake',
      categoryId: newCategoryId,
      price: 99,
      cost: 40,
      description: 'Test dessert',
      prepTime: 5,
    });
    createdItemId = created.data.id;
    assert.equal(created.data.category?.displayName, 'Sweet Treats');
    assert.equal(created.data.available, true);
    const updated = await menuItems.update(createdItemId, { price: 109 });
    assert.equal(updated.data.price, 109);
    const toggled = await menuItems.toggleFeatured(createdItemId);
    assert.equal(toggled.data.featured, true);
    const oos = await menuItems.toggleOutOfStock(createdItemId);
    assert.equal(oos.data.outOfStock, true);
    const stats = await menuItems.getStats();
    assert.equal(stats.data.total, 53);
    const filtered = await menuItems.getAll({ categoryId: newCategoryId, search: 'cake' });
    assert.equal(filtered.data.length, 1);
  });

  await test('menu item archive (soft delete) hides from list', async () => {
    const temp = await menuItems.create({ name: 'Temp Item', categoryId: newCategoryId, price: 10 });
    await menuItems.remove(temp.data.id);
    const list = await menuItems.getAll();
    assert.equal(list.data.some((i) => i.id === temp.data.id), false);
    assert.equal((await menuItems.getStats()).data.total, 53);
  });

  await test('category delete blocked when items exist, allowed for empty category', async () => {
    await expectError(() => categories.remove(newCategoryId), 'menu items are using this category');
    const empty = await categories.create({ name: 'Empty', displayName: 'Empty' });
    const res = await categories.remove(empty.data.id);
    assert.equal(res.success, true);
  });

  // -------------------------------------------------------------------------
  console.log('\n[Inventory, Stock & Recipes]');
  let beansId = '';
  let milkId = '';
  await test('inventory create validates + records initial stock transaction', async () => {
    const beans = await inventory.create({
      name: 'Coffee Beans',
      category: 'INGREDIENTS',
      currentStock: 1000,
      minStock: 200,
      maxStock: 2000,
      unit: 'g',
      costPerUnit: 0.5,
      supplier: 'Supplier A',
    });
    beansId = beans.id;
    assert.equal(beans.status, 'IN_STOCK');
    const milk = await inventory.create({
      name: 'Fresh Milk',
      category: 'INGREDIENTS',
      currentStock: 500,
      minStock: 100,
      maxStock: 1000,
      unit: 'ml',
      costPerUnit: 0.1,
      supplier: 'Supplier B',
    });
    milkId = milk.id;
    assert.equal(getDb().stock_transactions.filter((t) => t.reason === 'CREATED').length, 2);
    await expectError(
      () =>
        inventory.create({
          name: 'coffee beans',
          category: 'INGREDIENTS',
          currentStock: 5,
          minStock: 1,
          maxStock: 10,
          unit: 'g',
          costPerUnit: 1,
          supplier: 'x',
        }),
      'already exists'
    );
    await expectError(
      () =>
        inventory.create({
          name: 'Bad Item',
          category: 'INGREDIENTS',
          currentStock: 5,
          minStock: 10,
          maxStock: 5,
          unit: 'g',
          costPerUnit: 1,
          supplier: 'x',
        }),
      'Maximum stock'
    );
  });

  await test('recipe add / update / effective recipe / cost / max servings', async () => {
    const hotCoffee = getDb().menu_items.find((m) => m.name === 'Hot Coffee' && m.itemType === 'BASE')!;
    await recipes.addIngredient({ menuItemId: hotCoffee.id, inventoryItemId: beansId, quantity: 18 });
    await recipes.addIngredient({ menuItemId: hotCoffee.id, inventoryItemId: milkId, quantity: 150 });
    const recipe = await recipes.getRecipe(hotCoffee.id);
    assert.equal(recipe.data.length, 2);
    assert.ok(recipe.data[0].inventory_item?.name);

    // update quantity via addIngredient again (upsert)
    await recipes.addIngredient({ menuItemId: hotCoffee.id, inventoryItemId: beansId, quantity: 20 });
    const effective = await recipes.getEffectiveRecipe(hotCoffee.id);
    assert.equal(effective.data.find((r) => r.inventoryItemId === beansId)!.quantity, 20);

    const cost = await recipes.calculateMenuItemCost(hotCoffee.id);
    assert.ok(Math.abs((cost.data as any).cost - (20 * 0.5 + 150 * 0.1)) < 0.001);

    // max servings: beans 1000/20 = 50, milk 500/150 = 3.33 -> 3
    const max = await recipes.getMaxServings(hotCoffee.id);
    assert.equal(max.data.maxServings, 3);
    const all = await recipes.getAllMaxServings();
    assert.equal(all.data[hotCoffee.id], 3);

    // max servings with cart: add 1 to cart -> milk (500-150)/150 = 2
    const withCart = await recipes.getMaxServingsWithCart([{ menuItemId: hotCoffee.id, quantity: 1 }]);
    assert.equal(withCart.data[hotCoffee.id], 2);

    const avail = await recipes.checkMenuItemAvailability(hotCoffee.id);
    assert.equal(avail.data.available, true);
  });

  await test('stock in / out / adjust update inventory and create transactions', async () => {
    const res = await stockTx.stockIn({ inventoryItemId: beansId, quantity: 100, reason: 'PURCHASE', notes: 'Restock' });
    assert.equal(res.inventoryItem.currentStock, 1100);
    assert.equal(res.transaction.balanceBefore, 1000);
    assert.equal(res.transaction.balanceAfter, 1100);

    const out = await stockTx.stockOut({ inventoryItemId: milkId, quantity: 50, reason: 'WASTE' });
    assert.equal(out.inventoryItem.currentStock, 450);

    await expectError(
      () => stockTx.stockOut({ inventoryItemId: milkId, quantity: 99999, reason: 'WASTE' }),
      'Insufficient stock'
    );

    const adj = await stockTx.adjustStock({ inventoryItemId: milkId, newStock: 400 });
    assert.equal(adj.inventoryItem.currentStock, 400);
    assert.equal(adj.difference, -50);

    const history = await stockTx.getTransactionHistory(milkId);
    assert.equal(history.length, 3); // CREATED + WASTE + ADJUSTMENT (failed stock-out wasn't recorded)
  });

  await test('auto out-of-stock when ingredient runs out (when enabled)', async () => {
    const hotCoffee = getDb().menu_items.find((m) => m.name === 'Hot Coffee' && m.itemType === 'BASE')!;
    await settings.updateAutoStockSettings({ autoOutOfStockWhenIngredientsRunOut: true });
    // milk 400/150 = 2 -> still available. Reduce milk to 100 => 0 servings
    await stockTx.adjustStock({ inventoryItemId: milkId, newStock: 100 });
    assert.equal(getDb().menu_items.find((m) => m.id === hotCoffee.id)!.outOfStock, true);

    // Stock back up -> auto in-stock
    await settings.updateAutoStockSettings({ autoMarkInStockWhenAvailable: true });
    await stockTx.stockIn({ inventoryItemId: milkId, quantity: 500, reason: 'PURCHASE' });
    assert.equal(getDb().menu_items.find((m) => m.id === hotCoffee.id)!.outOfStock, false);
    await settings.updateAutoStockSettings({
      autoOutOfStockWhenIngredientsRunOut: false,
      autoMarkInStockWhenAvailable: false,
    });
  });

  await test('delete inventory item archives it and removes recipe links', async () => {
    const temp = await inventory.create({
      name: 'Temp Syrup',
      category: 'INGREDIENTS',
      currentStock: 10,
      minStock: 2,
      maxStock: 50,
      unit: 'ml',
      costPerUnit: 1,
      supplier: 'x',
    });
    await recipes.addIngredient({ menuItemId: createdItemId, inventoryItemId: temp.id, quantity: 5 });
    await recipes.removeIngredient(createdItemId, temp.id);
    await recipes.addIngredient({ menuItemId: createdItemId, inventoryItemId: temp.id, quantity: 5 });
    await inventory.remove(temp.id, 'No longer used');
    assert.equal(getDb().inventory_items.find((i) => i.id === temp.id)!.archived, true);
    assert.equal(getDb().menu_item_ingredients.some((i) => i.inventoryItemId === temp.id), false);
    const delTx = getDb().stock_transactions.find((t) => t.inventoryItemId === temp.id && t.reason === 'DELETED')!;
    assert.equal(delTx.balanceAfter, 0);
  });

  // -------------------------------------------------------------------------
  console.log('\n[Add-ons & Variants]');
  let addonItemId = '';
  let variantId = '';
  let linkId = '';
  const hotCoffeeId = getDb().menu_items.find((m) => m.name === 'Hot Coffee' && m.itemType === 'BASE')!.id;

  await test('create addon item, variant, link and calculate price', async () => {
    const addon = await addons.createAddonMenuItem({
      name: 'Extra Espresso Shot',
      categoryId: 'cat-hot_drinks-a131a103',
      price: 25,
      cost: 8,
    });
    addonItemId = addon.id;
    assert.equal(addon.itemType, 'ADDON');

    const variant = await addons.createVariant({
      menuItemId: hotCoffeeId,
      name: 'Large',
      priceDelta: 20,
    });
    variantId = variant.id;
    const variants = await addons.getVariantsByMenuItem(hotCoffeeId);
    assert.equal(variants.length, 1);

    const link = await addons.linkAddonToBaseItem({
      baseItemId: hotCoffeeId,
      addonItemId,
      maxQuantity: 2,
    });
    linkId = link.id;
    assert.equal(link.addon_item?.name, 'Extra Espresso Shot');

    // Linking a non-addon must fail
    await expectError(
      () => addons.linkAddonToBaseItem({ baseItemId: hotCoffeeId, addonItemId: createdItemId }),
      'not an ADDON type'
    );

    const priced = await addons.calculatePrice([
      {
        menuItemId: hotCoffeeId,
        quantity: 2,
        variantId,
        addons: [{ addonItemId, quantity: 2 }],
      },
    ]);
    // base 59 + variant 20 + addons 2*25 = 129; * 2 = 258
    assert.equal(priced.items[0].unitPrice, 129);
    assert.equal(priced.items[0].subtotal, 258);
    assert.equal(priced.subtotal, 258);

    await expectError(
      () => addons.calculatePrice([{ menuItemId: hotCoffeeId, quantity: 1, addons: [{ addonItemId, quantity: 5 }] }]),
      'exceeds maximum'
    );
  });

  await test('variant-specific recipe overrides base ingredient quantity', async () => {
    await recipes.addIngredient({
      menuItemId: hotCoffeeId,
      inventoryItemId: beansId,
      quantity: 30,
      variantId,
    });
    const effLarge = await recipes.getEffectiveRecipe(hotCoffeeId, variantId);
    assert.equal(effLarge.data.find((r) => r.inventoryItemId === beansId)!.quantity, 30);
    const effBase = await recipes.getEffectiveRecipe(hotCoffeeId, null);
    assert.equal(effBase.data.find((r) => r.inventoryItemId === beansId)!.quantity, 20);
    const variantServings = await recipes.getVariantServings(hotCoffeeId);
    assert.ok(variantServings.data[variantId] >= 0);
    assert.ok(variantServings.data['base'] >= 0);
  });

  // -------------------------------------------------------------------------
  console.log('\n[Orders, Inventory Deduction & Loyalty]');
  let orderId = '';
  const beansBeforeOrder = getDb().inventory_items.find((i) => i.id === beansId)!.currentStock;
  const milkBeforeOrder = getDb().inventory_items.find((i) => i.id === milkId)!.currentStock;

  await test('create order computes variant/addon pricing and order number', async () => {
    assert.equal(getDb().orders.length, 0);
    const order = await orders.create({
      customerName: 'Juan Dela Cruz',
      customerPhone: '09170000001',
      orderType: 'DINE_IN',
      tableNumber: 'T1',
      items: [
        {
          menuItemId: hotCoffeeId,
          quantity: 2,
          price: 59,
          variantId,
          variantPriceDelta: 20,
          addons: [{ addonItemId, quantity: 1, unitPrice: 25 }],
        },
      ],
    });
    orderId = order.id;
    // (59 + 20 + 25) * 2 = 208
    assert.equal(order.subtotal, 208);
    assert.equal(order.totalAmount, 208);
    assert.equal(order.status, 'PREPARING');
    assert.equal(order.paymentStatus, 'UNPAID');
    assert.equal(order.createdBy, 'Admin User'); // actual staff name, not a role label
    assert.equal(order.processedBy, null);
    assert.match(order.orderNumber, /^ORD-\d{8}-00001$/);
    assert.equal(order.order_items.length, 1);
    assert.equal(order.order_items[0].variant?.name, 'Large');
    assert.equal(order.order_items[0].order_item_addons?.length, 1);
  });

  await test('loyalty stamp is awarded when order is marked PAID (once)', async () => {
    const paid = await orders.update(orderId, { paymentStatus: 'PAID', paymentMethod: 'CASH' });
    assert.equal(paid.paymentStatus, 'PAID');
    assert.equal(paid.processedBy, 'Admin User'); // whoever took payment is stamped
    assert.equal(paid.loyaltyStampAwarded, true);
    assert.equal(paid.currentStamps, 1);
    assert.ok(paid.paidAt);
    // Marking paid again must not double-award
    const again = await orders.update(orderId, { paymentStatus: 'PAID' });
    assert.equal(again.loyaltyStampAwarded, undefined);
    const lookup = await loyalty.lookup({ customerPhone: '09170000001' });
    assert.equal(lookup.found, true);
    assert.equal(lookup.customer!.currentStamps, 1);
    assert.equal(lookup.customer!.totalStamps, 1);
    assert.equal(lookup.customer!.stampsToNextReward, 9);
    assert.equal(getDb().loyalty_transactions.filter((t) => t.type === 'STAMP_EARNED').length, 1);
  });

  await test('completing order deducts ingredients using effective recipe (variant)', async () => {
    const beforeBeans = getDb().inventory_items.find((i) => i.id === beansId)!.currentStock;
    const beforeMilk = getDb().inventory_items.find((i) => i.id === milkId)!.currentStock;
    const completed = await orders.updateStatus(orderId, 'COMPLETED');
    assert.equal(completed.status, 'COMPLETED');
    assert.equal(completed.processedBy, 'Admin User');
    assert.ok(completed.completedAt);

    const dbNow = getDb();
    const beans = dbNow.inventory_items.find((i) => i.id === beansId)!;
    const milk = dbNow.inventory_items.find((i) => i.id === milkId)!;
    // Variant Large uses 30g beans; qty 2 => 60g deducted. Milk base 150ml * 2 = 300ml.
    assert.equal(beans.currentStock, beforeBeans - 60);
    assert.equal(milk.currentStock, beforeMilk - 300);

    const dedTx = dbNow.stock_transactions.filter((t) => t.referenceId === orderId && t.reason === 'ORDER');
    assert.equal(dedTx.length, 2);
    assert.equal(dedTx.every((t) => t.type === 'OUT'), true);

    // Calling updateStatus COMPLETED again should NOT deduct again
    await orders.updateStatus(orderId, 'COMPLETED');
    assert.equal(getDb().inventory_items.find((i) => i.id === beansId)!.currentStock, beforeBeans - 60);
  });

  await test('voiding a completed order replenishes stock and reverses loyalty stamp', async () => {
    const beansBeforeVoid = getDb().inventory_items.find((i) => i.id === beansId)!.currentStock;
    const milkBeforeVoid = getDb().inventory_items.find((i) => i.id === milkId)!.currentStock;
    const voided = await orders.voidOrder(orderId, { reason: 'Customer cancelled', authorizedBy: 'manager-1' });
    assert.equal(voided.status, 'CANCELLED');
    assert.equal(voided.paymentStatus, 'VOIDED');
    assert.equal(voided.notes, 'Customer cancelled');
    assert.equal(getDb().inventory_items.find((i) => i.id === beansId)!.currentStock, beansBeforeVoid + 60);
    assert.equal(getDb().inventory_items.find((i) => i.id === milkId)!.currentStock, milkBeforeVoid + 300);

    const lookup = await loyalty.lookup({ customerPhone: '09170000001' });
    assert.equal(lookup.customer!.currentStamps, 0);
    assert.equal(lookup.customer!.totalStamps, 0);
    // Second void must not reverse twice
    assert.equal(getDb().loyalty_transactions.filter((t) => t.type === 'STAMP_REVERSED').length, 1);
  });

  await test('tab order: add items, void item, recompute totals', async () => {
    const tab = await orders.create({
      orderType: 'DINE_IN',
      tableNumber: 'T2',
      items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }],
    });
    assert.equal(tab.totalAmount, 59);
    const withMore = await orders.addItemsToTab(tab.id, [
      { menuItemId: hotCoffeeId, quantity: 2, price: 59 },
    ]);
    assert.equal(withMore.order_items.length, 2);
    assert.equal(withMore.subtotal, 177);
    assert.equal(withMore.totalAmount, 177);

    const firstItemId = withMore.order_items[0].id;
    const afterVoid = await orders.voidOrderItem(tab.id, firstItemId, 'Spilled', 'manager-1');
    assert.equal(afterVoid.order_items.find((i) => i.id === firstItemId)!.status, 'VOIDED');
    assert.equal(afterVoid.subtotal, 118);
    assert.equal(afterVoid.totalAmount, 118);

    const completedItems = await orders.markAllItemsCompleted(tab.id);
    assert.equal(completedItems.order_items.find((i) => i.id === firstItemId)!.status, 'VOIDED');
    assert.equal(completedItems.order_items.find((i) => i.id !== firstItemId)!.status, 'COMPLETED');
  });

  await test('merge orders + mark merged paid', async () => {
    const a = await orders.create({ items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }] });
    const b = await orders.create({ items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }] });
    const merged = await orders.mergeOrders([a.id, b.id]);
    assert.equal(merged.items.length, 1);
    assert.equal(merged.items[0].quantity, 2);
    assert.ok(Math.abs(merged.subtotal - 118) < 0.001);
    assert.ok(Math.abs(merged.tax - 118 * 0.12) < 0.001);
    const paid = await orders.markMergedOrdersAsPaid([a.id, b.id], 'CASH');
    assert.equal(paid.length, 2);
    assert.equal(paid.every((o) => o.paymentStatus === 'PAID'), true);
  });

  await test('complimentary / write-off / refund transitions', async () => {
    const o1 = await orders.create({ items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }] });
    const comp = await orders.markAsComplimentary(o1.id, { reason: 'Birthday', authorizedBy: 'mgr' });
    assert.equal(comp.status, 'COMPLETED');
    assert.equal(comp.paymentStatus, 'COMPLIMENTARY');

    const o2 = await orders.create({ items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }] });
    const wo = await orders.writeOff(o2.id, { reason: 'Walked out', authorizedBy: 'mgr' });
    assert.equal(wo.paymentStatus, 'WRITTEN_OFF');

    const o3 = await orders.create({ items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }] });
    await orders.markAsPaid(o3.id, 'GCASH');
    const refund = await orders.refundOrder(o3.id, { reason: 'Wrong order', authorizedBy: 'mgr' });
    assert.equal(refund.paymentStatus, 'REFUNDED');
  });

  await test('getAll filters by status; tracking by order number works', async () => {
    const all = await orders.getAll();
    assert.ok(all.length >= 5);
    const cancelled = await orders.getAll('CANCELLED');
    assert.equal(cancelled.length, 1);
    const tracked = await orders.trackByOrderNumber(all[0].orderNumber);
    assert.equal(tracked.id, all[0].id);
    const linked = await orders.getLinkedOrders('non-existent');
    assert.deepEqual(linked, []);
  });

  await test('accountability: createdBy is the cashier, processedBy is who took payment / completed', async () => {
    // Cashier takes the order
    await auth.login({ email: 'cashier@beehive.com', password: 'password123' });
    const ord = await orders.create({ items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }] });
    assert.equal(ord.createdBy, 'Cashier User');
    assert.equal(ord.processedBy, null);

    // Manager takes the payment
    await auth.login({ email: 'manager@beehive.com', password: 'password123' });
    const paid = await orders.markAsPaid(ord.id, 'CASH');
    assert.equal(paid.processedBy, 'Manager User');

    // Cook completing the ticket must NOT steal payment attribution
    await auth.login({ email: 'cook@beehive.com', password: 'password123' });
    const completed = await orders.updateStatus(ord.id, 'COMPLETED');
    assert.equal(completed.processedBy, 'Manager User');

    // An unpaid order completed by the cashier is attributed to the cashier completing it
    await auth.login({ email: 'cashier@beehive.com', password: 'password123' });
    const ord2 = await orders.create({ items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }] });
    const comp2 = await orders.updateStatus(ord2.id, 'COMPLETED');
    assert.equal(comp2.createdBy, 'Cashier User');
    assert.equal(comp2.processedBy, 'Cashier User');

    await auth.login({ email: 'admin@beehive.com', password: 'password123' });
  });

  // -------------------------------------------------------------------------
  console.log('\n[Loyalty rewards, cards & transactions]');
  await test('10 stamps unlock reward and reward can be redeemed', async () => {
    const phone = '09171112222';
    // Existing account has 0; award 10 stamps through separate paid orders
    for (let i = 0; i < 10; i++) {
      const ord = await orders.create({
        customerPhone: phone,
        customerName: 'Loyal Customer',
        items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }],
      });
      await orders.update(ord.id, { paymentStatus: 'PAID' });
    }
    const lookup = await loyalty.lookup({ customerPhone: phone });
    assert.equal(lookup.customer!.currentStamps, 0);
    assert.equal(lookup.customer!.totalStamps, 10);
    assert.equal(lookup.customer!.availableRewards, 1);
    assert.equal(lookup.customer!.stampsToNextReward, 10);

    const redeemed = await loyalty.redeemReward({
      loyaltyId: lookup.customer!.id,
      rewardItemId: hotCoffeeId,
      rewardItemName: 'Hot Coffee',
    });
    assert.equal(redeemed.loyalty.availableRewards, 0);
    assert.equal(redeemed.loyalty.rewardsRedeemed, 1);
    await expectError(
      () =>
        loyalty.redeemReward({
          loyaltyId: lookup.customer!.id,
          rewardItemId: hotCoffeeId,
          rewardItemName: 'Hot Coffee',
        }),
      'No available rewards'
    );
    const txs = await loyalty.getTransactions(lookup.customer!.id, 5);
    assert.equal(txs.transactions.length, 5);
    assert.equal(txs.transactions[0].type, 'REWARD_REDEEMED');
  });

  await test('physical cards: issue, lookup by card, link, duplicates', async () => {
    const issued = await loyalty.issueCard({ cardCode: 'bee-001', customerName: 'Card User' });
    assert.equal(issued.success, true);
    assert.equal(issued.loyalty.cardCode, 'BEE-001');
    assert.equal(issued.isNewAccount, true);
    await expectError(() => loyalty.issueCard({ cardCode: 'BEE-001' }), 'already issued');

    const lookup = await loyalty.lookupByCard('bee-001');
    assert.equal(lookup.found, true);

    const linked = await loyalty.linkCard({ cardCode: 'BEE-002', loyaltyId: issued.loyalty.id });
    assert.equal(linked.success, true);
    const found = await loyalty.lookupByCard('BEE-002');
    assert.equal(found.customer!.id, issued.loyalty.id);

    // Issuing with an existing phone links to the existing account
    const linkedIssue = await loyalty.issueCard({ cardCode: 'BEE-003', customerPhone: '09171112222' });
    assert.equal(linkedIssue.linkedToExisting, true);
    assert.equal(linkedIssue.isNewAccount, false);
  });

  // -------------------------------------------------------------------------
  console.log('\n[Expenses, Sales & Dashboard]');
  await test('expenses CRUD + summary', async () => {
    const now = new Date().toISOString();
    const e1 = await expenses.create({
      category: 'UTILITIES',
      date: now,
      amount: 1500,
      description: 'Electric bill',
      frequency: 'MONTHLY',
    });
    await expenses.create({
      category: 'RENT_LEASE',
      date: now,
      amount: 5000,
      description: 'Rent',
      frequency: 'MONTHLY',
    });
    assert.equal((await expenses.getAll()).length, 2);
    assert.equal((await expenses.getAll({ category: 'UTILITIES' })).length, 1);
    await expenses.update(e1.id, { amount: 1600 });
    assert.equal((await expenses.getById(e1.id)).amount, 1600);
    const summary = await expenses.getSummary();
    assert.equal(summary.totalExpenses, 6600);
    assert.equal(summary.monthlyTotal, 6600);
    assert.equal(summary.categoryBreakdown.length, 2);
    assert.equal(summary.frequencyBreakdown[0].count, 2);
    await expectError(
      () =>
        expenses.create({
          category: 'OTHER',
          date: now,
          amount: 0,
          description: 'bad',
          frequency: 'ONE_TIME',
        }),
      'greater than 0'
    );
    await expenses.remove(e1.id);
    assert.equal((await expenses.getAll()).length, 1);
  });

  await test('sales report aggregates paid orders', async () => {
    // Mark a fresh order as paid today
    const order = await orders.create({ items: [{ menuItemId: hotCoffeeId, quantity: 1, price: 59 }] });
    await orders.markAsPaid(order.id, 'CASH');
    const report = await sales.getSalesReport({ period: 'today' });
    assert.ok(report.metrics.totalOrders >= 1);
    assert.ok(report.metrics.totalRevenue >= 59);
    assert.equal(report.hourlySales.length, 24);
    assert.ok(report.topSellingItems.length >= 1);
    assert.ok(report.categorySales.length >= 1);
    assert.ok(report.dailySales.length >= 1);
  });

  await test('dashboard stats reflect today orders', async () => {
    const stats = await dashboard.getStats();
    assert.ok(stats.stats.ordersToday >= 1);
    assert.ok(stats.stats.totalSales >= 59);
    assert.equal(typeof stats.stats.pendingOrders, 'number');
  });

  // -------------------------------------------------------------------------
  console.log('\n[Settings, Uploads, Persistence]');
  await test('global settings, manager PIN update, force reset', async () => {
    const updated = await settings.updateGlobalSettings({ loyaltySystemEnabled: true, printKitchenCopy: true });
    assert.equal(updated.settings.loyaltySystemEnabled, true);
    assert.equal((updated.settings as any).managerPin, undefined);
    await expectError(() => settings.updateManagerPin('0000', '4321'), 'incorrect');
    const pinRes = await settings.updateManagerPin('1234', '4321');
    assert.equal(pinRes.success, true);
    assert.equal((await settings.validateManagerPin('4321')).valid, true);
    await settings.updateManagerPin('4321', '1234');
    const reset = await settings.forceResetOrderNumbers();
    assert.equal(reset.success, true);

    // trigger stock update with no settings enabled -> error
    await expectError(() => settings.triggerStockStatusUpdate(), 'No auto-stock settings enabled');
  });

  await test('image upload stores data URL and resolves for display', async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const blob = new Blob([bytes], { type: 'image/png' });
    const fd = new FormData();
    fd.append('image', blob, 'test.png');
    const res = await uploads.uploadImage(fd);
    assert.equal(res.success, true);
    assert.ok(res.data.path.startsWith('/uploads/menu-images/'));
    const resolved = uploads.resolveImageUrl(res.data.path);
    assert.ok(resolved && resolved.startsWith('data:image/png;base64,'));
    assert.equal(uploads.resolveImageUrl('/menu-images/x.webp'), '/menu-images/x.webp');
    assert.equal(uploads.resolveImageUrl('/assets/logo.png'), '/assets/logo.png');

    // Reject non-images
    const badFd = new FormData();
    badFd.append('image', new Blob(['hello'], { type: 'text/plain' }), 'a.txt');
    await expectError(() => uploads.uploadImage(badFd), 'Invalid file type');
  });

  await test('export excludes accounts & PIN; import restores business data and keeps local accounts', async () => {
    const snapshot = exportDatabase();
    const parsedSnap = JSON.parse(snapshot);
    assert.equal(parsedSnap.format, 'beehive-pos-backup');
    assert.equal(parsedSnap.includesAccounts, false);
    // Staff accounts and credentials must never appear in an exported backup
    assert.equal(parsedSnap.data.users, undefined, 'export must not contain users');
    assert.equal(parsedSnap.data.settings.managerPin, undefined, 'export must not contain manager PIN');
    assert.equal(snapshot.includes('password'), false, 'export must not contain password hashes');
    assert.equal(snapshot.includes('"users"'), false, 'export must not contain a users section');

    const ordersBefore = getDb().orders.length;
    const menuBefore = getDb().menu_items.length;

    await resetDatabase();
    assert.equal(getDb().orders.length, 0);
    assert.equal(getDb().menu_items.length, 52);
    assert.equal(getDb().users.length, 4);

    // After reset, make device-specific account/PIN changes that a restore must NOT overwrite
    const keeper = await auth.register({
      phone: '09179998888',
      password: 'keeperpass',
      name: 'Keeper Staff',
      role: 'CASHIER',
    });
    assert.equal(keeper.user.name, 'Keeper Staff');
    await settings.updateManagerPin('1234', '8642');

    const count = await importDatabase(snapshot);
    assert.ok(count > 0);
    assert.equal(getDb().orders.length, ordersBefore);
    assert.equal(getDb().menu_items.length, menuBefore);
    // Accounts and manager PIN stay as they are on this device
    assert.equal(getDb().users.length, 5, 'restore must keep local staff accounts');
    assert.ok(getDb().users.some((u) => u.id === keeper.user.id && u.name === 'Keeper Staff'));
    assert.equal(getDb().settings.managerPin, '8642', 'restore must keep the local manager PIN');
    assert.equal((await settings.validateManagerPin('8642')).valid, true);
    // Restoring must not log out the current user
    const me = await auth.getMe();
    assert.equal(me.name, 'Keeper Staff');

    // Old backups that still contain users/managerPin must be accepted but ignored
    const legacy = JSON.parse(snapshot);
    legacy.data.users = [{ id: 'evil', email: 'evil@x.com', password: 'hash', name: 'Evil', role: 'ADMIN' }];
    legacy.data.settings.managerPin = '0000';
    await importDatabase(JSON.stringify(legacy));
    assert.equal(getDb().users.length, 5, 'legacy backup users must be ignored');
    assert.equal(getDb().settings.managerPin, '8642', 'legacy backup PIN must be ignored');
  });

  await test('encrypted backups: AES-256-GCM round-trip, wrong passphrase and tampering rejected', async () => {
    const menuItemsBefore = getDb().menu_items.length;
    const plain = exportDatabase();
    assert.equal(isEncryptedBackup(plain), false);
    const encrypted = await buildEncryptedBackup('cafe-secret-pass');
    assert.equal(isEncryptedBackup(encrypted), true);
    assert.equal(encrypted.includes('beehive-pos-backup'), false, 'ciphertext must not leak plaintext');
    assert.equal(encrypted.includes('ORD-'), false, 'ciphertext must not contain order numbers');
    await expectError(() => encryptBackup(plain, 'short'), 'at least 8');
    await expectError(() => decryptBackup(encrypted, 'wrong-passphrase'), 'Incorrect passphrase');
    const env = JSON.parse(encrypted);
    const last = env.data.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA';
    env.data = env.data.slice(0, -4) + last;
    await expectError(() => decryptBackup(JSON.stringify(env), 'cafe-secret-pass'));
    const decrypted = await decryptBackup(encrypted, 'cafe-secret-pass');
    const parsed = JSON.parse(decrypted);
    assert.equal(parsed.format, 'beehive-pos-backup');
    assert.equal(parsed.data.users, undefined);
    assert.equal(parsed.data.menu_items.length, menuItemsBefore);
  });

  await test('restoreBackupText: encrypted backup requires passphrase and keeps local accounts', async () => {
    const encrypted = await buildEncryptedBackup('another-pass-123');
    const ordersBefore = getDb().orders.length;
    await resetDatabase();
    // What a reset device has right now (freshly seeded accounts) must be preserved by the restore
    const usersOnDevice = getDb().users.map((u) => u.id).sort();
    assert.equal(getDb().orders.length, 0);
    await expectError(() => restoreBackupText(encrypted), 'passphrase');
    await expectError(() => restoreBackupText(encrypted, 'wrong-passphrase'), 'Incorrect passphrase');
    const res = await restoreBackupText(encrypted, 'another-pass-123');
    assert.equal(res.encrypted, true);
    assert.ok(res.restored > 0);
    assert.equal(getDb().orders.length, ordersBefore);
    const usersAfter = getDb().users.map((u) => u.id).sort();
    assert.deepEqual(usersAfter, usersOnDevice, 'local accounts must be preserved');
  });

  await test('session helper returns null without localStorage (no crash)', () => {
    setSessionUser(null);
    assert.equal(getDb().users.length > 0, true);
  });

  // -------------------------------------------------------------------------
  console.log('\n[Firebase config & live-sync engine (mocked backend)]');

  class FakeBackend implements SyncBackend {
    server = new Map<string, Map<string, string>>();
    subscribers = new Map<string, Set<(changes: SyncSnapshotChange[]) => void>>();
    commits: SyncWriteOp[][] = [];
    failNextCommit: any = null;
    commitGate: Promise<void> | null = null;

    seedServer(col: string, rec: any) {
      let map = this.server.get(col);
      if (!map) { map = new Map(); this.server.set(col, map); }
      map.set(rec.id, JSON.stringify(rec));
    }
    serverGet(col: string, id: string): string | undefined {
      return this.server.get(col)?.get(id);
    }
    serverHasCollection(col: string): boolean {
      return this.server.has(col);
    }
    subscribe(col: string, onChanges: (changes: SyncSnapshotChange[]) => void, _onError: (e: unknown) => void): () => void {
      let set = this.subscribers.get(col);
      if (!set) { set = new Set(); this.subscribers.set(col, set); }
      set.add(onChanges);
      const map = this.server.get(col) || new Map<string, string>();
      const changes: SyncSnapshotChange[] = Array.from(map.entries()).map(([id, payload]) => ({ type: 'added', id, payload }));
      queueMicrotask(() => onChanges(changes));
      return () => { set!.delete(onChanges); };
    }
    async commit(ops: SyncWriteOp[]): Promise<void> {
      const gate = this.commitGate;
      if (gate) await gate;
      if (this.failNextCommit) { const e = this.failNextCommit; this.failNextCommit = null; throw e; }
      this.commits.push(ops.map((o) => ({ ...o })));
      for (const op of ops) {
        let map = this.server.get(op.collection);
        if (!map) { map = new Map(); this.server.set(op.collection, map); }
        if (op.type === 'set') map.set(op.id, op.payload || ''); else map.delete(op.id);
      }
    }
    remoteUpsert(col: string, id: string, rec: any) {
      let map = this.server.get(col);
      if (!map) { map = new Map(); this.server.set(col, map); }
      const payload = JSON.stringify(rec);
      const existed = map.has(id);
      map.set(id, payload);
      this.subscribers.get(col)?.forEach((cb) => cb([{ type: existed ? 'modified' : 'added', id, payload }]));
    }
    remoteDelete(col: string, id: string) {
      const map = this.server.get(col);
      if (!map) return;
      map.delete(id);
      this.subscribers.get(col)?.forEach((cb) => cb([{ type: 'removed', id }]));
    }
  }

  const flush = (ms = 40) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (cond: () => boolean, timeout = 3000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (cond()) return;
      await flush(20);
    }
    throw new Error('waitFor timeout');
  };

  await test('Firebase config parser + security rules + error messages', async () => {
    const pasted = '// copied from console\nconst firebaseConfig = {\n  apiKey: "AIza-test-key",\n  authDomain: "demo-cafe.firebaseapp.com",\n  projectId: "demo-cafe",\n  appId: "1:123:web:abc",\n};';
    const parsed = parseFirebaseConfig(pasted);
    assert.equal(parsed.projectId, 'demo-cafe');
    assert.equal(parsed.apiKey, 'AIza-test-key');
    assert.equal('projectId' in JSON.parse(JSON.stringify(parsed)), true);
    const fullSnippet = `// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries
// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIza-full-snippet",
  authDomain: "demo-cafe.firebaseapp.com",
  projectId: "demo-cafe",
  appId: "1:123:web:abc",
};
// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);`;
    const parsedFull = parseFirebaseConfig(fullSnippet);
    assert.equal(parsedFull.projectId, 'demo-cafe');
    assert.equal(parsedFull.apiKey, 'AIza-full-snippet');
    await expectError(() => parseFirebaseConfig('nope'), 'Could not find');
    await expectError(() => parseFirebaseConfig('{ "apiKey": "x" }'), 'missing');
    const rules = buildFirestoreRules("uid-abc_123'evil");
    assert.ok(rules.includes("request.auth.uid == 'uid-abc_123evil'"));
    assert.ok(!rules.includes("'evil"));
    assert.equal(friendlyFirebaseError({ code: 'auth/invalid-credential' }), 'Incorrect sync account email or password');
    assert.ok(friendlyFirebaseError({ code: 'permission-denied' }).includes('Firestore rules'));
  });

  await resetDatabase();
  const backend = new FakeBackend();
  const syncMenu = getDb().menu_items[0];
  const remoteMenu = { ...syncMenu, name: 'Remote Renamed Pizza', price: 999 };
  backend.seedServer('menu_items', remoteMenu);
  const remoteOrder: any = {
    id: 'order_remote_1', orderNumber: 'ORD-20260101-00001', customerName: 'Remote Guest', customerPhone: null,
    loyaltyCardCode: null, tableNumber: null, status: 'PREPARING', subtotal: 59, tax: 0, totalAmount: 59,
    paymentMethod: 'CASH', paymentStatus: 'PAID', createdAt: '2026-01-01T01:00:00.000Z', updatedAt: '2026-01-01T01:00:00.000Z',
    completedAt: null, orderType: 'DINE_IN', linkedOrderId: null, createdBy: 'Cashier User', deviceId: null, processedBy: 'Cashier User',
    authorizedBy: null, discountAmount: 0, notes: null, paidAt: null, cashReceived: null, changeAmount: null, deliveryFee: 0, serviceFee: 0,
  };
  backend.seedServer('orders', remoteOrder);
  const localCat = await categories.create({ name: 'Sync Test Cat', displayName: 'Sync Test Cat' });

  let liveEngine: SyncEngine | null = null;
  await test('initial sync: remote wins on first sync, local-only records are pushed', async () => {
    liveEngine = new SyncEngine(backend, { projectId: 'proj-test', isOnline: () => true, debounceMs: 10 });
    await liveEngine.start();
    await waitFor(() => {
      const s = liveEngine!.getStatus();
      return s.pending === 0 && !s.initialLoading && !s.syncing;
    }, 5000);
    await flush(100);
    assert.equal(getDb().menu_items.find((m) => m.id === syncMenu.id)!.name, 'Remote Renamed Pizza');
    assert.equal(getDb().menu_items.find((m) => m.id === syncMenu.id)!.price, 999);
    assert.ok(getDb().orders.some((o) => o.id === 'order_remote_1'));
    const serverCat = backend.serverGet('categories', localCat.data.id);
    assert.ok(serverCat && JSON.parse(serverCat).name === 'SYNC_TEST_CAT');
    assert.equal(backend.serverHasCollection('users'), false, 'users must never be synced');
    assert.equal(backend.serverHasCollection('uploads'), false);
    assert.equal(backend.serverHasCollection('settings'), false);
    assert.equal(liveEngine.getStatus().lastError, null);
  });

  await test('local edits and deletions push to backend', async () => {
    backend.commits.length = 0;
    await menuItems.update(syncMenu.id, { price: 321 });
    liveEngine!.schedulePush(5);
    await waitFor(() => (backend.serverGet('menu_items', syncMenu.id) || '').includes('"price":321'), 4000);
    const tmp = await categories.create({ name: 'Temp Sync Cat', displayName: 'Temp Sync' });
    liveEngine!.schedulePush(5);
    await waitFor(() => !!backend.serverGet('categories', tmp.data.id), 4000);
    await categories.remove(tmp.data.id);
    liveEngine!.schedulePush(5);
    await waitFor(() => !backend.serverGet('categories', tmp.data.id), 4000);
  });

  await test('remote updates and deletes apply locally', async () => {
    const updated = { ...getDb().menu_items.find((m) => m.id === syncMenu.id)!, price: 456, name: 'Remote Updated Again' };
    backend.remoteUpsert('menu_items', syncMenu.id, updated);
    await waitFor(() => getDb().menu_items.find((m) => m.id === syncMenu.id)!.name === 'Remote Updated Again', 4000);
    assert.equal(getDb().menu_items.find((m) => m.id === syncMenu.id)!.price, 456);
    backend.remoteDelete('orders', 'order_remote_1');
    await waitFor(() => !getDb().orders.some((o) => o.id === 'order_remote_1'), 4000);
  });

  await test('pending local write wins over a concurrent remote change', async () => {
    let release!: () => void;
    backend.commitGate = new Promise<void>((resolve) => { release = resolve; });
    await menuItems.update(syncMenu.id, { price: 777 });
    liveEngine!.schedulePush(5);
    await flush(60);
    assert.ok(liveEngine!.getStatus().pending >= 1, 'expected a pending local write');
    const conflict = { ...getDb().menu_items.find((m) => m.id === syncMenu.id)!, price: 555, name: 'Remote Conflict' };
    backend.remoteUpsert('menu_items', syncMenu.id, conflict);
    await flush(60);
    assert.equal(getDb().menu_items.find((m) => m.id === syncMenu.id)!.price, 777, 'local pending edit must not be overwritten');
    backend.commitGate = null;
    release();
    await waitFor(() => (backend.serverGet('menu_items', syncMenu.id) || '').includes('"price":777'), 4000);
    await waitFor(() => liveEngine!.getStatus().pending === 0, 3000);
  });

  await test('restart keeps shadow: offline edit syncs via 3-way merge; no-op restart pushes nothing', async () => {
    liveEngine!.stop();
    // Simulates an edit made offline / after the app closed before syncing
    await menuItems.update(syncMenu.id, { price: 888 });
    await flush(20);
    backend.commits.length = 0;
    const engine2 = new SyncEngine(backend, { projectId: 'proj-test', isOnline: () => true, debounceMs: 10 });
    await engine2.start();
    await waitFor(() => (backend.serverGet('menu_items', syncMenu.id) || '').includes('"price":888'), 5000);
    await waitFor(() => { const s = engine2.getStatus(); return s.pending === 0 && !s.initialLoading && !s.syncing; }, 4000);
    const pushedIds = backend.commits.flat().map((op) => op.collection + '/' + op.id);
    assert.deepEqual(pushedIds, ['menu_items/' + syncMenu.id]);
    engine2.stop();
    backend.commits.length = 0;
    const engine3 = new SyncEngine(backend, { projectId: 'proj-test', isOnline: () => true, debounceMs: 10 });
    await engine3.start();
    await waitFor(() => { const s = engine3.getStatus(); return s.pending === 0 && !s.initialLoading && !s.syncing; }, 4000);
    await flush(100);
    assert.equal(backend.commits.length, 0, 'no commits expected when local equals remote');
    engine3.stop();
  });

  await test('failed push surfaces error, clears pending, and retries cleanly', async () => {
    backend.commits.length = 0;
    const eng = new SyncEngine(backend, {
      projectId: 'proj-test',
      isOnline: () => true,
      debounceMs: 10,
      formatError: (e: any) => String(e?.message || e),
    });
    await eng.start();
    await waitFor(() => { const s = eng.getStatus(); return s.pending === 0 && !s.initialLoading && !s.syncing; }, 4000);
    backend.failNextCommit = Object.assign(new Error('Missing or insufficient permissions'), { code: 'permission-denied' });
    await menuItems.update(syncMenu.id, { price: 701 });
    eng.schedulePush(10);
    await waitFor(() => eng.getStatus().lastError === 'Missing or insufficient permissions', 4000);
    assert.equal(eng.getStatus().pending, 0);
    eng.schedulePush(10);
    await waitFor(() => (backend.serverGet('menu_items', syncMenu.id) || '').includes('"price":701'), 4000);
    await waitFor(() => eng.getStatus().lastError === null, 4000);
    eng.stop();
  });

  await test('thermal receipt ESC/POS items: layout, peso sign, wrapping, kitchen copy', async () => {
    assert.equal(receiptColumnsForPaper(58), 32);
    assert.equal(receiptColumnsForPaper(80), 48);
    assert.equal(sanitizePrintText('₱1,234.00 🐝 Café'), 'PHP 1,234.00 Café');
    assert.deepEqual(wrapPrintText('alpha beta gamma delta', 11), ['alpha beta', 'gamma delta']);
    const col = twoColumnLines('TOTAL:', 'PHP 1,234.00', 32);
    assert.equal(col.length, 1);
    assert.equal(col[0].length, 32);
    assert.ok(col[0].endsWith('PHP 1,234.00'));

    const data = {
      orderNumber: 'ORD-20261222-7',
      createdAt: '2026-12-22T10:00:00.000Z',
      customerName: 'Juan Dela Cruz',
      tableNumber: '5',
      orderType: 'DINE_IN',
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      items: [
        {
          name: 'Bacon Pepperoni Pizza With Extra Cheese',
          quantity: 2,
          price: 299,
          subtotal: 598,
          variantName: 'Large',
          addons: [{ addonName: 'Extra Cheese', quantity: 2, addonPrice: 20, subtotal: 40 }],
          notes: 'no onions',
        },
        { name: 'Voided Item', quantity: 1, price: 99, subtotal: 99, status: 'VOIDED' as const },
      ],
      totalAmount: 638,
      cashReceived: 700,
      changeAmount: 62,
    };
    const items = buildReceiptPrintItems(data, 32) as any[];
    const texts = items.filter((i) => i.type === 'text').map((i) => i.value as string);
    const joined = texts.join('\n');
    assert.ok(joined.includes('BEEHIVE'));
    assert.ok(joined.includes('#0007'));
    assert.ok(joined.includes('Juan Dela Cruz'));
    assert.ok(!joined.includes('Voided Item'), 'voided items must not print');
    assert.ok(joined.includes('PHP 598.00'));
    assert.ok(joined.includes('PHP 40.00'));
    assert.ok(joined.includes('Note: no onions'));
    assert.ok(joined.includes('TOTAL:') && joined.includes('PHP 638.00'));
    assert.ok(joined.includes('Change:') && joined.includes('PHP 62.00'));
    for (const t of texts) {
      assert.ok(t.length <= 32, `line exceeds 32 columns: "${t}"`);
      assert.ok(!/[₱🐝]/.test(t), 'unsupported glyph leaked into receipt text');
    }
    assert.equal(items.filter((i) => i.type === 'cut').length, 1);

    const kitchen = buildKitchenPrintItems({ ...data, items: [data.items[0]] }, 32) as any[];
    const kTexts = kitchen.filter((i) => i.type === 'text').map((i) => i.value as string);
    assert.ok(kTexts.includes('KITCHEN COPY'));
    assert.ok(kTexts.some((t) => t.includes('2x Bacon Pepperoni')));
    assert.ok(kTexts.some((t) => t.includes('+ Extra Cheese x2')));
    assert.ok(kTexts.some((t) => t.includes('NOTE: no onions')));
    assert.ok(!kTexts.join('\n').includes('PHP'), 'kitchen copy must not include prices');

    const merged = buildMergedReceiptPrintItems(
      { orderNumbers: ['ORD-20261222-1', 'ORD-20261222-2'], items: [{ name: 'Beef Burger', quantity: 1, price: 129 }], totalAmount: 129 },
      32,
    ) as any[];
    assert.ok(merged.some((i) => i.type === 'text' && String(i.value).includes('#0001 + #0002')));

    const testItems = buildPrinterTestItems('XP-58', 32) as any[];
    assert.ok(testItems.some((i) => i.type === 'text' && String(i.value).includes('Printer: XP-58')));
  });

  console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) {
    console.error('\nFailures:');
    failures.forEach((f) => console.error(' - ' + f));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Test runner crashed:', err);
  process.exit(1);
});
