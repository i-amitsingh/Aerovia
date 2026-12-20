-- CreateTable
CREATE TABLE "Aircraft" (
    "id" TEXT NOT NULL,
    "owner" UUID NOT NULL,
    "operator" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "base" TEXT NOT NULL,
    "seats" INTEGER NOT NULL,
    "range" INTEGER NOT NULL,
    "rate" INTEGER NOT NULL,
    "amenities" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Aircraft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Grounding" (
    "id" TEXT NOT NULL,
    "planeId" TEXT NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Grounding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Charter" (
    "id" UUID NOT NULL,
    "customer" UUID NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "start" TIMESTAMP(3) NOT NULL,
    "end" TIMESTAMP(3) NOT NULL,
    "returning" BOOLEAN NOT NULL,
    "guests" INTEGER NOT NULL,
    "notes" TEXT NOT NULL,
    "preferred" TEXT,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Charter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quote" (
    "id" TEXT NOT NULL,
    "requestId" UUID NOT NULL,
    "planeId" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "terms" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,
    "depositRef" TEXT,
    "balanceRef" TEXT,

    CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Aircraft_owner_idx" ON "Aircraft"("owner");

-- CreateIndex
CREATE INDEX "Grounding_planeId_start_idx" ON "Grounding"("planeId", "start");

-- CreateIndex
CREATE INDEX "Charter_customer_idx" ON "Charter"("customer");

-- CreateIndex
CREATE UNIQUE INDEX "Quote_depositRef_key" ON "Quote"("depositRef");

-- CreateIndex
CREATE UNIQUE INDEX "Quote_balanceRef_key" ON "Quote"("balanceRef");

-- CreateIndex
CREATE UNIQUE INDEX "Quote_requestId_planeId_key" ON "Quote"("requestId", "planeId");

-- AddForeignKey
ALTER TABLE "Grounding" ADD CONSTRAINT "Grounding_planeId_fkey" FOREIGN KEY ("planeId") REFERENCES "Aircraft"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Charter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_planeId_fkey" FOREIGN KEY ("planeId") REFERENCES "Aircraft"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_depositRef_fkey" FOREIGN KEY ("depositRef") REFERENCES "bookings"("reference") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_balanceRef_fkey" FOREIGN KEY ("balanceRef") REFERENCES "bookings"("reference") ON DELETE SET NULL ON UPDATE CASCADE;

