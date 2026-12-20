-- DropForeignKey
ALTER TABLE "Quote" DROP CONSTRAINT "Quote_requestId_fkey";

-- AddForeignKey
ALTER TABLE "Aircraft" ADD CONSTRAINT "Aircraft_owner_fkey" FOREIGN KEY ("owner") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charter" ADD CONSTRAINT "Charter_customer_fkey" FOREIGN KEY ("customer") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "Charter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

