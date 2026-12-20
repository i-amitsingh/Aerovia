-- CreateTable
CREATE TABLE "bookings" (
    "reference" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "searchId" UUID NOT NULL,
    "itinerary" JSONB NOT NULL,
    "passengers" JSONB NOT NULL,
    "total" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("reference")
);

-- CreateIndex
CREATE INDEX "bookings_userId_createdAt_idx" ON "bookings"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_userId_searchId_key" ON "bookings"("userId", "searchId");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

