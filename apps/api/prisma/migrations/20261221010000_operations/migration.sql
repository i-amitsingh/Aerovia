CREATE INDEX "bookings_status_reference_idx" ON "bookings" ("status", "reference");
CREATE INDEX "bookings_paidAt_idx" ON "bookings" ("paidAt");
CREATE INDEX "bookings_createdAt_reference_idx" ON "bookings" ("createdAt","reference");
CREATE INDEX "users_verification_updated_at_idx" ON "users" ("verification","updated_at");
CREATE INDEX "Quote_planeId_idx" ON "Quote" ("planeId");
