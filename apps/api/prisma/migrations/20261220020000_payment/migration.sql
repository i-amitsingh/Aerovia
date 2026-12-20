-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "gatewayOrder" TEXT,
ADD COLUMN     "mailStatus" TEXT NOT NULL DEFAULT 'NONE',
ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "paymentId" TEXT,
ADD COLUMN     "refundAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "refundId" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'PENDING';

-- CreateIndex
CREATE UNIQUE INDEX "bookings_gatewayOrder_key" ON "bookings"("gatewayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_paymentId_key" ON "bookings"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_refundId_key" ON "bookings"("refundId");

UPDATE bookings SET status='LEGACY' WHERE status='PENDING';
