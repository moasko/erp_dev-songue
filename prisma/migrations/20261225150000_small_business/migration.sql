-- AlterTable
ALTER TABLE "Company" ADD COLUMN "taxRegime" TEXT;
ALTER TABLE "BankAccount" ADD COLUMN "posKey" TEXT;
ALTER TABLE "SalesInvoice" ADD COLUMN "stockedAt" TIMESTAMP(3);
ALTER TABLE "PurchaseInvoice" ADD COLUMN "taxCents" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PurchaseInvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "itemId" TEXT,
    "name" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCost" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PurchaseInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseInvoiceLine_invoiceId_idx" ON "PurchaseInvoiceLine"("invoiceId");
CREATE INDEX "PurchaseInvoiceLine_itemId_idx" ON "PurchaseInvoiceLine"("itemId");

-- AddForeignKey
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT "PurchaseInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "PurchaseInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseInvoiceLine" ADD CONSTRAINT "PurchaseInvoiceLine_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CatalogItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Les comptes de la caisse étaient retrouvés par leur nom : les renommer en
-- créait un second. Ils portent désormais une clé fixe.
UPDATE "BankAccount" a SET "posKey" = k.key
FROM (
  SELECT DISTINCT ON ("companyId", key) id, key FROM (
    SELECT id, "companyId", "createdAt", CASE
      WHEN "type" = 'Cash' AND "name" = 'Caisse boutique' THEN 'cash'
      WHEN "type" = 'Cash' AND "name" = 'Mobile money' THEN 'mobile'
      WHEN "type" = 'CreditCard' AND "name" = 'Paiement carte' THEN 'card' END AS key
    FROM "BankAccount"
  ) named WHERE key IS NOT NULL ORDER BY "companyId", key, "createdAt"
) k WHERE a.id = k.id;
UPDATE "BankAccount" SET "type" = 'MobileMoney' WHERE "posKey" = 'mobile';

-- CreateIndex
CREATE UNIQUE INDEX "BankAccount_companyId_posKey_key" ON "BankAccount"("companyId", "posKey");

-- Coordonnées saisies seulement dans le modèle de devis : reprises dans la
-- fiche de l'entreprise, seule source désormais.
UPDATE "Company" c SET
  "legalName" = COALESCE(c."legalName", q."legalName"), "logoUrl" = COALESCE(c."logoUrl", q."logoUrl"),
  "address" = COALESCE(c."address", q."address"), "phone" = COALESCE(c."phone", q."phone"),
  "email" = COALESCE(c."email", q."email"), "taxId" = COALESCE(c."taxId", q."taxId")
FROM "QuoteSettings" q WHERE q."companyId" = c.id;

-- Fonctions facultatives, éteintes sauf si elles contiennent déjà des données.
INSERT INTO "ModuleDefinition" ("id", "key", "name", "category") VALUES
  ('prospects', 'prospects', 'Prospects et opportunités', 'Facultatif'),
  ('attendance', 'attendance', 'Présences et congés', 'Facultatif')
ON CONFLICT ("key") DO NOTHING;
INSERT INTO "CompanyModule" ("companyId", "moduleId", "enabled")
SELECT c.id, 'prospects', EXISTS (SELECT 1 FROM "Lead" l WHERE l."companyId" = c.id) OR EXISTS (SELECT 1 FROM "Deal" d WHERE d."companyId" = c.id) FROM "Company" c
ON CONFLICT DO NOTHING;
INSERT INTO "CompanyModule" ("companyId", "moduleId", "enabled")
SELECT c.id, 'attendance', EXISTS (SELECT 1 FROM "LeaveRequest" l WHERE l."companyId" = c.id) OR EXISTS (SELECT 1 FROM "Attendance" a WHERE a."companyId" = c.id) FROM "Company" c
ON CONFLICT DO NOTHING;
