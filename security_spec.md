# TicketWave Security Specification

## 1. Data Invariants
1. **PII Isolation**: `/users/{userId}`, `/orders/{orderId}`, and `/tickets/{ticketId}` contain email/phone/holder data and are strictly readable only by the owning user, the event's organizer (for orders/tickets on their own event), or a verified Admin.
2. **No Self-Assigned Admin**: Users registering in `/users/{userId}` can only set `role: 'CUSTOMER'` or `'ORGANIZER'`; `ADMIN` is never allowed from client writes. `/admins/{userId}` forbids all client writes.
3. **Verified Identity**: All authenticated writes require `request.auth != null && request.auth.token.email_verified == true`.
4. **Organizer Ownership**: Only `event.organizerUid == request.auth.uid` or verified Admin can edit an event, change its status, add/edit ticket tiers, scan tickets belonging to that event, or read its attendee tickets/orders.
5. **Immutable Ownership & Timestamps**: `uid`, `organizerUid`, `customerUid`, `eventId`, `orderId`, `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
6. **Terminal State Locking**: Once a ticket reaches `USED`, `CANCELLED`, or `REFUNDED`, non-admin users cannot revert it to `VALID`. Once an order reaches `REFUNDED` or `CANCELLED`, non-admin users cannot change it to `PAID`.
7. **Strict Validation & Anti-Shadow-Fields**: Every `create` checks `hasAll` + `hasOnly`, type checks, regex ID checks (`^[a-zA-Z0-9_\-]+$`), and string `.size()` limits. Every `update` wraps validation with `isValid[Entity]()` and `affectedKeys().hasOnly(...)`.
8. **Secure List Queries**: Every `allow list` rule enforces `resource.data` predicates directly so unauthorized queries fail closed.

## 2. The Dirty Dozen Adversarial Payloads
1. **Self-Promote Admin**: Create `/users/u1` with `{ role: "ADMIN" }` -> DENIED.
2. **Unverified Admin Email Spoof**: Request with `email: "adeotiisrael2022@gmail.com"` and `email_verified: false` reading `/audit_logs` -> DENIED.
3. **Cross-User PII Read**: User `u2` reading `/users/u1` -> DENIED.
4. **Cross-Organizer Event Hijack**: User `u2` updating `/events/evt_1` owned by `u1` -> DENIED.
5. **Shadow Field Injection**: Create `/events/evt_2` with extra field `isFeaturedOverride: true` -> DENIED.
6. **ID Poisoning**: Create `/events/bad id with spaces and $$$` -> DENIED.
7. **Ticket Price Tampering**: Buyer updating `/events/evt_1/ticketTypes/tt_1` field `priceKobo: 0` -> DENIED.
8. **Blanket Ticket Scraping**: User `u2` listing `/tickets` without filtering `customerUid == 'u2'` or `organizerUid == 'u2'` -> DENIED.
9. **Double-Scan Ticket Revert**: Organizer updating ticket from `status: "USED"` back to `"VALID"` -> DENIED.
10. **Forged Timestamp**: Create `/events/evt_3` with `createdAt` set to a client-chosen past date -> DENIED.
11. **Orphan Ticket Tier**: Create `/events/nonexistent/ticketTypes/tt_1` -> DENIED.
12. **Audit Log Tampering**: User updating or deleting `/audit_logs/log_1` -> DENIED.
