ALTER TABLE "bookings"
 ADD COLUMN "inventory" TEXT NOT NULL DEFAULT 'mock',
 ADD COLUMN "offerId" TEXT,
 ADD COLUMN "offerDigest" TEXT,
 ADD COLUMN "offerExpires" TIMESTAMP(3),
 ADD COLUMN "supplierOrder" TEXT,
 ADD COLUMN "pnr" TEXT,
 ADD COLUMN "tickets" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE UNIQUE INDEX "bookings_supplierOrder_key" ON "bookings"("supplierOrder");
CREATE INDEX "bookings_pnr_idx" ON "bookings"("pnr");
