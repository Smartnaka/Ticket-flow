import crypto from 'crypto';
import express from 'express';
import { db } from '../db/database';
import { syncFirebaseUserToDb } from '../middleware/appAuth';
import checkoutRoutes from '../routes/checkoutRoutes';
import adminRoutes from '../routes/adminRoutes';
import eventRoutes from '../routes/eventRoutes';
import paymentRoutes from '../routes/paymentRoutes';
import { AuthService } from '../services/auth';
import { EmailService } from '../services/email';
import { PaystackPaymentProvider } from '../services/payment/paystack';
import { TicketService } from '../services/ticket';
import { WebhookService } from '../services/webhook';
import {
  normalizeEmail,
  normalizeName,
  normalizeNigerianPhoneInput,
  toNigerianE164,
} from '../utils/authValidation';
import { buildCsvContent, escapeCsvCell, sanitizeFilename } from '../utils/csv';

async function runAllTests() {
  db.seedInitialDataForDevelopment();
  console.log('----------------------------------------------------');
  console.log('   TICKETWAVE PRODUCTION TEST SUITE RUNNER         ');
  console.log('----------------------------------------------------');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`  ✓ PASSED: ${testName}`);
      passed++;
    } else {
      console.error(`  ✕ FAILED: ${testName}`);
      failed++;
    }
  }

  // TEST 0: Signup input normalization
  console.log('\n0. UNIT TEST: Signup Input Normalization');
  assert(normalizeName('  Chidi   Okonkwo  ') === 'Chidi Okonkwo', 'Name whitespace is normalized');
  assert(normalizeEmail('  CHIDI@EXAMPLE.COM ') === 'chidi@example.com', 'Email is trimmed and normalized');
  const normalizedLocalPhone = normalizeNigerianPhoneInput('0801 234-5678');
  assert(toNigerianE164(normalizedLocalPhone.digits) === '+2348012345678', 'Local Nigerian phone is converted to E.164');
  const normalizedInternationalPhone = normalizeNigerianPhoneInput('+234 (801) 234-5678');
  assert(toNigerianE164(normalizedInternationalPhone.digits) === '+2348012345678', 'International Nigerian phone is not double-prefixed');
  assert(Boolean(normalizeNigerianPhoneInput('801abc5678').error), 'Unsupported phone characters are rejected');

  // TEST 1: Price calculation in minor units (Kobo)
  console.log('\n1. UNIT TEST: Price & Fee Calculations (Kobo)');
  const subtotalKobo = 2000000; // ₦20,000
  const platformFeePercent = 5;
  const platformFeeKobo = Math.round(subtotalKobo * (platformFeePercent / 100)); // ₦1,000 = 100000 kobo
  const processingFeeKobo = 30000; // ₦300
  const totalKobo = subtotalKobo + platformFeeKobo + processingFeeKobo; // ₦21,300 = 2130000 kobo

  assert(platformFeeKobo === 100000, 'Platform fee 5% calculation accurate');
  assert(totalKobo === 2130000, 'Total kobo calculation accurate');

  // TEST 2: Ticket Inventory Lock & Concurrency Simulation
  console.log('\n2. CONCURRENCY TEST: Buying the Last Ticket & Simultaneous Lock Check');
  const testTtId = 'tt_test_stock_001';
  db.ticketTypes.set(testTtId, {
    id: testTtId,
    event_id: 'evt_test',
    name: 'Limited Stock Ticket',
    description: 'Only 1 ticket remaining',
    price_kobo: 500000,
    currency: 'NGN',
    quantity_available: 1,
    quantity_reserved: 0,
    quantity_sold: 0,
    sales_start: new Date().toISOString(),
    sales_end: new Date().toISOString(),
    max_per_customer: 1,
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const firstReservation = db.reserveTicketInventory(testTtId, 1);
  assert(firstReservation === true, 'First customer successfully reserved last ticket');

  const secondReservation = db.reserveTicketInventory(testTtId, 1);
  assert(secondReservation === false, 'Second simultaneous attempt to buy last ticket rejected (sold out)');

  db.releaseTicketReservation(testTtId, 1);

  // TEST 3: Idempotent Webhook Processing & Duplicate Rejection
  console.log('\n3. INTEGRATION TEST: Webhook Signature & Idempotency');
  const testRef = `TW-PAY-TEST-${Date.now()}`;
  db.orders.set('ord_test_001', {
    id: 'ord_test_001',
    customer_id: 'cust_001',
    customer_name: 'Test Customer',
    customer_email: 'test@example.com',
    event_id: 'evt_tech_summit_2026',
    event_title: 'Test Tech Event',
    currency: 'NGN',
    subtotal_kobo: 500000,
    platform_fee_kobo: 25000,
    processing_fee_kobo: 30000,
    total_kobo: 555000,
    status: 'PENDING',
    payment_reference: testRef,
    expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  db.orderItems.set('ord_test_001', [
    {
      id: 'item_test_1',
      order_id: 'ord_test_001',
      ticket_type_id: 'tt_regular_001',
      ticket_type_name: 'Regular Pass',
      quantity: 1,
      unit_price_kobo: 500000,
      subtotal_kobo: 500000,
    },
  ]);

  const rawPayload = JSON.stringify({
    event: 'charge.success',
    id: `evt_provider_${testRef}`,
    data: {
      reference: testRef,
      amount: 555000,
      currency: 'NGN',
    },
  });

  const prevPaystackWebhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  if (!prevPaystackWebhookSecret) {
    process.env.PAYSTACK_WEBHOOK_SECRET = 'tw_test_webhook_secret';
  }
  const paystackProvider = new PaystackPaymentProvider();
  const validSignature = paystackProvider.generateWebhookSignature(rawPayload);

  // Test 3a: Invalid signature
  const invalidSigRes = await WebhookService.processPaymentWebhook('paystack', rawPayload, 'invalid_sig');
  assert(invalidSigRes.statusCode === 401, 'Invalid signature rejected with HTTP 401');

  // Test 3b: First webhook delivery
  const firstWebhookRes = await WebhookService.processPaymentWebhook('paystack', rawPayload, validSignature);
  assert(firstWebhookRes.statusCode === 200 && firstWebhookRes.response.status === 'success', 'First webhook successfully processed and marked order as PAID');

  const orderAfterWebhook = db.getOrderById('ord_test_001');
  assert(orderAfterWebhook?.status === 'PAID', 'Order status updated to PAID');

  // Test 3c: Duplicate webhook delivery
  const duplicateWebhookRes = await WebhookService.processPaymentWebhook('paystack', rawPayload, validSignature);
  assert(duplicateWebhookRes.statusCode === 200 && duplicateWebhookRes.response.status === 'ignored_duplicate', 'Duplicate webhook delivery safely ignored without double-processing');

  // TEST 4: Ticket QR Code Scanning & Double-Scan Prevention
  console.log('\n4. INTEGRATION TEST: QR Code Validation & Anti-Double-Scan');
  const generatedTickets = await TicketService.generateTicketsForOrder('ord_test_001');
  assert(generatedTickets.length === 1, 'Ticket generated for order');

  const tkt = generatedTickets[0];
  const orgUserId = 'usr_org_001';
  const orgProfile = Array.from(db.organizers.values()).find((o) => o.user_id === orgUserId);

  // First scan
  const scan1 = await TicketService.validateAndScanTicket(tkt.ticket_number, orgProfile!.id, orgUserId);
  assert(scan1.success === true && scan1.message.includes('✓ Ticket Valid'), 'First QR scan validated successfully');

  // Second scan (Attempt double entry)
  const scan2 = await TicketService.validateAndScanTicket(tkt.ticket_number, orgProfile!.id, orgUserId);
  assert(scan2.success === false && scan2.message.includes('✕ Ticket Already Used'), 'Double-scan prevented with explicit error message');

  // TEST 5: Order Expiration Cron Simulation
  console.log('\n5. UNIT TEST: Order Expiration Runner');
  const expiredOrdId = 'ord_expired_test';
  db.orders.set(expiredOrdId, {
    id: expiredOrdId,
    customer_id: 'cust_002',
    customer_name: 'Expired Customer',
    customer_email: 'expired@example.com',
    event_id: 'evt_tech_summit_2026',
    currency: 'NGN',
    subtotal_kobo: 500000,
    platform_fee_kobo: 25000,
    processing_fee_kobo: 30000,
    total_kobo: 555000,
    status: 'PENDING',
    payment_reference: 'TW-EXPIRED-001',
    expires_at: new Date(Date.now() - 1000).toISOString(), // Past timestamp
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const expiredCount = db.expirePendingOrders();
  assert(expiredCount >= 1, 'Pending order past expiration time successfully transitioned to EXPIRED');
  assert(db.orders.get(expiredOrdId)?.status === 'EXPIRED', 'Order status verified as EXPIRED');

  // TEST 6: Concurrent Ticket Generation Lock & Late Failure Webhook Guard
  console.log('\n6. CONCURRENCY & STATE TEST: Ticket Lock & Late Webhook Guard');
  const concurrentOrdId = 'ord_concurrent_tkt_001';
  const concurrentRef = `TW-PAY-CONC-${Date.now()}`;
  db.orders.set(concurrentOrdId, {
    id: concurrentOrdId,
    customer_id: 'cust_003',
    customer_name: 'Concurrent Buyer',
    customer_email: 'conc@example.com',
    event_id: 'evt_tech_summit_2026',
    event_title: 'Test Tech Event',
    currency: 'NGN',
    subtotal_kobo: 500000,
    platform_fee_kobo: 25000,
    processing_fee_kobo: 30000,
    total_kobo: 555000,
    status: 'PAID',
    payment_reference: concurrentRef,
    expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  db.orderItems.set(concurrentOrdId, [
    {
      id: 'item_conc_1',
      order_id: concurrentOrdId,
      ticket_type_id: 'tt_regular_001',
      ticket_type_name: 'Regular Pass',
      quantity: 2,
      unit_price_kobo: 500000,
      subtotal_kobo: 1000000,
    },
  ]);

  const [genA, genB] = await Promise.all([
    TicketService.generateTicketsForOrder(concurrentOrdId),
    TicketService.generateTicketsForOrder(concurrentOrdId),
  ]);
  const totalPersistedForOrd = Array.from(db.tickets.values()).filter((t) => t.order_id === concurrentOrdId).length;
  assert(genA.length === 2 && genB.length === 2 && totalPersistedForOrd === 2, 'Concurrent ticket generation produced exactly 2 unique tickets');

  const inventoryAfterGeneration = db.ticketTypes.get('tt_regular_001')!;
  assert(
    inventoryAfterGeneration.quantity_sold === 51 && inventoryAfterGeneration.quantity_reserved === 0,
    'Each issued ticket consumes exactly one reserved inventory unit',
  );

  await TicketService.generateTicketsForOrder(concurrentOrdId);
  const inventoryAfterRetry = db.ticketTypes.get('tt_regular_001')!;
  assert(
    inventoryAfterRetry.quantity_sold === inventoryAfterGeneration.quantity_sold &&
      inventoryAfterRetry.quantity_reserved === inventoryAfterGeneration.quantity_reserved,
    'Repeated fulfilment does not consume inventory twice',
  );

  const invalidTicket = {
    ...genA[0],
    id: `tkt_atomic_failure_${Date.now()}`,
    ticket_number: `TKT-ATOMIC-${Date.now()}`,
    ticket_type_id: 'tt_missing_atomic_test',
  };
  let atomicFailureRejected = false;
  try {
    db.persistTicketAndFinalizeSale(invalidTicket);
  } catch {
    atomicFailureRejected = true;
  }
  assert(
    atomicFailureRejected && !db.tickets.has(invalidTicket.id),
    'Atomic fulfilment rejects missing ticket types without persisting a ticket',
  );

  const atomicEventId = `evt_atomic_create_${Date.now()}`;
  const atomicTicketTypeId = `tt_atomic_create_${Date.now()}`;
  const atomicNow = new Date().toISOString();
  const atomicEvent = {
    id: atomicEventId,
    organizer_id: 'org_profile_001',
    organizer_name: 'Test Organizer',
    title: 'Atomic Event Creation Test',
    slug: `atomic-event-${Date.now()}`,
    description: 'Test event persistence',
    cover_image: '',
    location: 'Lagos',
    venue: 'Test Venue',
    city: 'Lagos',
    country: 'Nigeria',
    category: 'Technology & AI',
    start_date: new Date(Date.now() + 86400000).toISOString(),
    end_date: new Date(Date.now() + 90000000).toISOString(),
    status: 'PUBLISHED' as const,
    is_published: true,
    ticket_sales_start: atomicNow,
    ticket_sales_end: new Date(Date.now() + 86400000).toISOString(),
    max_capacity: 100,
    created_at: atomicNow,
    updated_at: atomicNow,
  };
  const atomicTicketType = {
    id: atomicTicketTypeId,
    event_id: atomicEventId,
    name: 'General Admission',
    description: '',
    price_kobo: 100000,
    currency: 'NGN',
    quantity_available: 100,
    quantity_reserved: 0,
    quantity_sold: 0,
    sales_start: atomicNow,
    sales_end: new Date(Date.now() + 86400000).toISOString(),
    max_per_customer: 5,
    is_active: true,
    created_at: atomicNow,
    updated_at: atomicNow,
  };
  db.persistEventWithTicketTypes(atomicEvent, [atomicTicketType]);
  assert(
    db.events.has(atomicEventId) && db.ticketTypes.has(atomicTicketTypeId),
    'Event and ticket tiers are persisted together',
  );

  const rejectedEventId = `evt_atomic_reject_${Date.now()}`;
  let mismatchedTierRejected = false;
  try {
    db.persistEventWithTicketTypes({ ...atomicEvent, id: rejectedEventId }, [
      { ...atomicTicketType, id: `tt_atomic_reject_${Date.now()}`, event_id: 'evt_wrong_owner' },
    ]);
  } catch {
    mismatchedTierRejected = true;
  }
  assert(
    mismatchedTierRejected && !db.events.has(rejectedEventId),
    'Event creation rejects ticket tiers belonging to another event without partial persistence',
  );

  const lateFailPayload = JSON.stringify({
    event: 'charge.failed',
    id: `evt_late_fail_${concurrentRef}`,
    data: { reference: concurrentRef, gateway_response: 'Late failure replay' },
  });
  const lateFailSig = paystackProvider.generateWebhookSignature(lateFailPayload);
  await WebhookService.processPaymentWebhook('paystack', lateFailPayload, lateFailSig);
  assert(db.orders.get(concurrentOrdId)?.status === 'PAID', 'Late charge.failed webhook cannot cancel an already PAID order');
  if (prevPaystackWebhookSecret === undefined) delete process.env.PAYSTACK_WEBHOOK_SECRET;
  else process.env.PAYSTACK_WEBHOOK_SECRET = prevPaystackWebhookSecret;

  // TEST 7: Development JWT fallback secret when JWT_SECRET is unset
  console.log('\n7. AUTH TEST: Development JWT Secret Fallback');
  const prevSecret = process.env.JWT_SECRET;
  const prevEnv = process.env.NODE_ENV;
  try {
    delete process.env.JWT_SECRET;
    process.env.NODE_ENV = 'development';
    const sampleUser = {
      id: 'usr_jwt_test',
      name: 'JWT Test',
      email: 'jwt@example.com',
      password_hash: 'hash',
      role: 'CUSTOMER' as const,
      is_verified: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const token = AuthService.generateToken(sampleUser);
    const decoded = AuthService.verifyToken(token);
    assert(Boolean(token) && decoded?.userId === 'usr_jwt_test', 'Dev fallback JWT secret signs and verifies tokens without manual env setup');
  } finally {
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }

  // TEST 8: Formula-safe CSV export helper
  console.log('\n8. CSV EXPORT TEST: Formula Neutralization & Filename Sanitization');
  assert(escapeCsvCell('=CMD|"/C calc"!A0') === '"\'=CMD|""/C calc""!A0"', 'Leading "=" formula is neutralized and quotes escaped');
  assert(escapeCsvCell('+2348012345678') === '"\'+2348012345678"', 'Leading "+" value is prefixed to prevent formula interpretation');
  assert(escapeCsvCell('@SUM(A1:A2)') === '"\'@SUM(A1:A2)"', 'Leading "@" formula is neutralized');
  const sampleCsv = buildCsvContent(['Name', 'Email'], [['Ada', 'ada@example.com']]);
  assert(sampleCsv === '"Name","Email"\r\n"Ada","ada@example.com"', 'CSV builder formats header and rows with CRLF');
  assert(sanitizeFilename('Lagos Tech Summit 2026!') === 'lagos-tech-summit-2026', 'Export filename is cleanly sanitized');

  // TEST 9: Firebase Google user sync & role protection
  console.log('\n9. AUTH TEST: Firebase Google User Sync & Privilege Escalation Guard');
  const testCustUid = `fb_cust_${Date.now()}`;
  const testOrgUid = `fb_org_${Date.now()}`;
  const testEscUid = `fb_esc_${Date.now()}`;
  const testAdminUid = `fb_admin_${Date.now()}`;
  try {
    const syncedCustomer = syncFirebaseUserToDb({
      uid: testCustUid,
      email: `${testCustUid}@example.com`,
      emailVerified: true,
      name: 'Google Attendee',
      isAdmin: false,
    });
    assert(syncedCustomer.role === 'CUSTOMER' && syncedCustomer.is_verified === true, 'New Google user defaults to verified CUSTOMER');

    const syncedOrganizer = syncFirebaseUserToDb(
      {
        uid: testOrgUid,
        email: `${testOrgUid}@example.com`,
        emailVerified: true,
        name: 'Google Host',
        isAdmin: false,
      },
      'ORGANIZER',
    );
    const createdOrgProfile = Array.from(db.organizers.values()).find((o) => o.user_id === testOrgUid);
    assert(syncedOrganizer.role === 'ORGANIZER' && Boolean(createdOrgProfile), 'First-time ORGANIZER Google sign-in creates organizer profile');

    const blockedEscalation = syncFirebaseUserToDb(
      {
        uid: testEscUid,
        email: `${testEscUid}@example.com`,
        emailVerified: true,
        name: 'Sneaky User',
        isAdmin: false,
      },
      'ADMIN',
    );
    assert(blockedEscalation.role === 'CUSTOMER', 'Non-admin user cannot self-escalate to ADMIN via preferredRole');

    const existingAdminBefore = db.getUserByEmail('adeotiisrael2022@gmail.com');
    const syncedUser = syncFirebaseUserToDb({
      uid: existingAdminBefore ? existingAdminBefore.id : testAdminUid,
      email: 'adeotiisrael2022@gmail.com',
      emailVerified: true,
      name: 'Israel Adeoti',
      isAdmin: true,
    });
    assert(syncedUser.role === 'ADMIN', 'Verified bootstrap admin retains ADMIN role during Firebase sync');

    const hostUser = syncFirebaseUserToDb(
      {
        uid: existingAdminBefore ? existingAdminBefore.id : testAdminUid,
        email: 'adeotiisrael2022@gmail.com',
        emailVerified: true,
        name: 'Israel Adeoti',
        isAdmin: true,
      },
      'ORGANIZER',
    );
    assert(hostUser.role === 'ADMIN', 'Verified bootstrap admin cannot downgrade through preferred role');

    if (existingAdminBefore) {
      hostUser.role = existingAdminBefore.role;
      db.users.set(existingAdminBefore.id, hostUser);
    } else {
      db.users.delete(testAdminUid);
      db.organizers.delete(`org_${testAdminUid}`);
    }
  } finally {
    db.users.delete(testCustUid);
    db.users.delete(testOrgUid);
    db.organizers.delete(`org_${testOrgUid}`);
    db.users.delete(testEscUid);
  }

  // TEST 10: Admin accounts blocked from booking tickets on backend
  console.log('\n10. RBAC TEST: Admin Accounts Blocked from Booking Tickets');
  const adminTestUserId = `usr_admin_block_${Date.now()}`;
  const adminTestUser = {
    id: adminTestUserId,
    name: 'Test Admin',
    email: `admin-block-${Date.now()}@example.com`,
    role: 'ADMIN' as const,
    is_verified: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  db.users.set(adminTestUserId, adminTestUser);
  const adminTestToken = AuthService.generateToken(adminTestUser);

  const testApp = express();
  testApp.use(express.json());
  testApp.use('/api/checkout', checkoutRoutes);
  const testServer = testApp.listen(0);
  try {
    const addr = testServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    const bookRes = await fetch(`${baseUrl}/api/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminTestToken}`,
      },
      body: JSON.stringify({
        event_id: 'evt_tech_summit_2026',
        customer_name: 'Admin Attempt',
        customer_email: adminTestUser.email,
        items: [{ ticket_type_id: 'tt_regular_001', quantity: 1 }],
      }),
    });
    assert(bookRes.status === 403, 'Admin POST /api/checkout is rejected with HTTP 403');

    const freeRes = await fetch(`${baseUrl}/api/checkout/orders/ord_test_001/confirm-free`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminTestToken}`,
      },
    });
    assert(freeRes.status === 403, 'Admin POST /api/checkout/orders/:id/confirm-free is rejected with HTTP 403');
  } finally {
    testServer.close();
    db.users.delete(adminTestUserId);
  }

  // TEST 11: Live-only Paystack & Bachs.io providers (no Flutterwave, no simulation)
  console.log('\n11. PAYMENT TEST: Live-Only Paystack & Bachs.io Providers');
  const buyerId = `usr_buyer_live_${Date.now()}`;
  const buyer = {
    id: buyerId,
    name: 'Live Checkout Buyer',
    email: `buyer-${Date.now()}@example.com`,
    role: 'CUSTOMER' as const,
    is_verified: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  db.users.set(buyerId, buyer);
  const buyerToken = AuthService.generateToken(buyer);

  const payApp = express();
  payApp.use(express.json());
  payApp.use('/api/checkout', checkoutRoutes);
  payApp.use('/api/payments', paymentRoutes);
  const payServer = payApp.listen(0);
  try {
    const addr = payServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;

    const provRes = await fetch(`${baseUrl}/api/payments/providers`);
    const provData = await provRes.json();
    const ids = Array.isArray(provData.providers) ? provData.providers.map((p: any) => p.id) : [];
    const hasLogos = Array.isArray(provData.providers) && provData.providers.every((p: any) => Boolean(p.logo_url));
    assert(
      provRes.status === 200 &&
        provData.default_provider === 'paystack' &&
        ids.length === 2 &&
        ids.includes('paystack') &&
        ids.includes('bachs') &&
        !ids.includes('flutterwave') &&
        hasLogos &&
        !('sandbox_mode' in provData),
      'GET /api/payments/providers returns only Paystack and Bachs.io with official logo URLs',
    );

    const coRes = await fetch(`${baseUrl}/api/checkout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${buyerToken}`,
      },
      body: JSON.stringify({
        event_id: 'evt_tech_summit_2026',
        customer_name: buyer.name,
        customer_email: buyer.email,
        items: [{ ticket_type_id: 'tt_regular_001', quantity: 1 }],
      }),
    });
    const coData = await coRes.json();
    assert(coRes.status === 201 && Boolean(coData.order?.payment_reference), 'Customer checkout creates pending order');

    const flwRes = await fetch(`${baseUrl}/api/payments/initialize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${buyerToken}`,
      },
      body: JSON.stringify({
        order_id: coData.order.id,
        provider_name: 'flutterwave',
      }),
    });
    assert(flwRes.status === 400, 'Flutterwave is rejected as unsupported provider');

    const initRes = await fetch(`${baseUrl}/api/payments/initialize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${buyerToken}`,
      },
      body: JSON.stringify({
        order_id: coData.order.id,
        provider_name: 'paystack',
        callback_url: `${baseUrl}/?ref=${coData.order.payment_reference}`,
      }),
    });
    assert(
      initRes.status === 503,
      'Unconfigured live payment provider returns HTTP 503 (no simulated checkout)',
    );

    const sbRes = await fetch(`${baseUrl}/api/payments/sandbox/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${buyerToken}`,
      },
      body: JSON.stringify({ reference: coData.order.payment_reference, outcome: 'success' }),
    });
    assert(sbRes.status === 404, 'Sandbox simulation endpoint is removed (HTTP 404)');
  } finally {
    payServer.close();
    db.users.delete(buyerId);
  }

  // TEST 12: Attendee roster access control and data isolation
  console.log('\n12. RBAC TEST: Attendee Roster Ownership & Admin Access');
  const rosterOwnerId = `usr_roster_owner_${Date.now()}`;
  const rosterOtherId = `usr_roster_other_${Date.now()}`;
  const rosterAdminId = `usr_roster_admin_${Date.now()}`;
  const rosterEventId = `evt_roster_test_${Date.now()}`;
  const rosterTicketId = `tkt_roster_test_${Date.now()}`;
  const rosterNow = new Date().toISOString();
  const rosterOwner = {
    id: rosterOwnerId, name: 'Roster Owner', email: `roster-owner-${Date.now()}@example.com`,
    role: 'ORGANIZER' as const, is_verified: true, created_at: rosterNow, updated_at: rosterNow,
  };
  const rosterOther = {
    id: rosterOtherId, name: 'Other Organizer', email: `roster-other-${Date.now()}@example.com`,
    role: 'ORGANIZER' as const, is_verified: true, created_at: rosterNow, updated_at: rosterNow,
  };
  const rosterAdmin = {
    id: rosterAdminId, name: 'Roster Admin', email: `roster-admin-${Date.now()}@example.com`,
    role: 'ADMIN' as const, is_verified: true, created_at: rosterNow, updated_at: rosterNow,
  };
  db.users.set(rosterOwnerId, rosterOwner);
  db.users.set(rosterOtherId, rosterOther);
  db.users.set(rosterAdminId, rosterAdmin);
  db.organizers.set(`org_${rosterOwnerId}`, {
    id: `org_${rosterOwnerId}`, user_id: rosterOwnerId, organization_name: 'Roster Owner Events',
    is_verified: true, created_at: rosterNow,
  });
  const rosterBaseEvent = Array.from(db.events.values())[0];
  if (rosterBaseEvent) {
    db.events.set(rosterEventId, {
      ...rosterBaseEvent, id: rosterEventId, organizer_id: `org_${rosterOwnerId}`,
      title: 'Private Roster Test Event', slug: `private-roster-${Date.now()}`,
    });
  }
  db.tickets.set(rosterTicketId, {
    ...tkt, id: rosterTicketId, event_id: rosterEventId, ticket_number: `TKT-ROSTER-${Date.now()}`,
    customer_name: 'Private Attendee', customer_email: 'private-attendee@example.com', created_at: rosterNow,
  });
  const rosterApp = express();
  rosterApp.use('/api/events', eventRoutes);
  const rosterServer = rosterApp.listen(0);
  try {
    const addr = rosterServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;
    const ownerToken = AuthService.generateToken(rosterOwner);
    const otherToken = AuthService.generateToken(rosterOther);
    const adminToken = AuthService.generateToken(rosterAdmin);
    const ownerRosterRes = await fetch(`${baseUrl}/api/events/${rosterEventId}/attendees`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const ownerRoster = await ownerRosterRes.json();
    assert(
      ownerRosterRes.status === 200 && ownerRoster.some((a: any) => a.id === rosterTicketId && a.attendee_email === 'private-attendee@example.com'),
      'Event owner can access attendee roster for their own event',
    );
    const otherRosterRes = await fetch(`${baseUrl}/api/events/${rosterEventId}/attendees`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert(otherRosterRes.status === 403, 'Another organizer cannot access attendee PII');
    const adminRosterRes = await fetch(`${baseUrl}/api/events/${rosterEventId}/attendees`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert(adminRosterRes.status === 200, 'Admin can access attendee roster for operational support');
    const unauthRosterRes = await fetch(`${baseUrl}/api/events/${rosterEventId}/attendees`);
    assert(unauthRosterRes.status === 401, 'Unauthenticated requests cannot access attendee roster');
  } finally {
    rosterServer.close();
    db.users.delete(rosterOwnerId);
    db.users.delete(rosterOtherId);
    db.users.delete(rosterAdminId);
    db.organizers.delete(`org_${rosterOwnerId}`);
    db.events.delete(rosterEventId);
    db.tickets.delete(rosterTicketId);
  }

  // TEST 13: Admin event monitoring and reversible moderation
  console.log('\\n13. RBAC TEST: Admin Event Monitoring & Moderation');
  const modAdminId = `usr_mod_admin_${Date.now()}`;
  const modOtherId = `usr_mod_other_${Date.now()}`;
  const modEventId = `evt_mod_test_${Date.now()}`;
  const modNow = new Date().toISOString();
  const modAdmin = {
    id: modAdminId, name: 'Moderation Admin', email: `mod-admin-${Date.now()}@example.com`,
    role: 'ADMIN' as const, is_verified: true, created_at: modNow, updated_at: modNow,
  };
  const modOther = {
    id: modOtherId, name: 'Regular Customer', email: `mod-user-${Date.now()}@example.com`,
    role: 'CUSTOMER' as const, is_verified: true, created_at: modNow, updated_at: modNow,
  };
  const modBaseEvent = Array.from(db.events.values())[0];
  db.users.set(modAdminId, modAdmin);
  db.users.set(modOtherId, modOther);
  if (modBaseEvent) {
    db.events.set(modEventId, {
      ...modBaseEvent, id: modEventId, title: 'Moderation Test Event',
      slug: `moderation-test-${Date.now()}`, status: 'PUBLISHED', is_published: true,
    });
  }
  const modApp = express();
  modApp.use(express.json());
  modApp.use('/api/admin', adminRoutes);
  const modServer = modApp.listen(0);
  try {
    const addr = modServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}/api/admin/events`;
    const adminToken = AuthService.generateToken(modAdmin);
    const otherToken = AuthService.generateToken(modOther);
    const adminList = await fetch(baseUrl, { headers: { Authorization: `Bearer ${adminToken}` } });
    const listedEvents = await adminList.json();
    assert(adminList.status === 200 && listedEvents.some((event: any) => event.id === modEventId), 'Admin can monitor all events, including non-public events');
    const forbiddenList = await fetch(baseUrl, { headers: { Authorization: `Bearer ${otherToken}` } });
    assert(forbiddenList.status === 403, 'Non-admin cannot access admin event monitoring');
    const unauthList = await fetch(baseUrl);
    assert(unauthList.status === 401, 'Unauthenticated user cannot access admin event monitoring');

    const disableRes = await fetch(`${baseUrl}/${modEventId}/moderation`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'disable', reason: 'Reported misleading event details.' }),
    });
    const disabled = await disableRes.json();
    assert(disableRes.status === 200 && disabled.event.status === 'DRAFT' && disabled.event.is_published === false, 'Admin can disable a published event from public discovery');
    assert(!db.getAllEvents({ publishedOnly: true }).some((event) => event.id === modEventId), 'Disabled event is excluded from public event discovery');

    const restoreRes = await fetch(`${baseUrl}/${modEventId}/moderation`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'restore', reason: 'Report reviewed and resolved.', restore_status: 'PUBLISHED' }),
    });
    const restored = await restoreRes.json();
    assert(restoreRes.status === 200 && restored.event.status === 'PUBLISHED' && restored.event.is_published === true, 'Admin can restore an event after review');

    const invalidReasonRes = await fetch(`${baseUrl}/${modEventId}/moderation`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ action: 'disable', reason: 'bad' }),
    });
    assert(invalidReasonRes.status === 400, 'Moderation requires a meaningful reason');
    const auditActions = Array.from(db.auditLogs.values()).filter((log) => log.entity_id === modEventId);
    assert(auditActions.some((log) => log.action === 'ADMIN_EVENT_DISABLED') && auditActions.some((log) => log.action === 'ADMIN_EVENT_RESTORED'), 'Moderation actions are written to audit logs');
  } finally {
    modServer.close();
    db.users.delete(modAdminId);
    db.users.delete(modOtherId);
    db.events.delete(modEventId);
  }

  console.log('----------------------------------------------------');
  console.log(`   TEST RESULTS SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('----------------------------------------------------');

  if (failed > 0) {
    process.exit(1);
  }
}

runAllTests().catch((err) => {
  console.error('Test runner exception:', err);
  process.exit(1);
});
