BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Keep writes from racing the backfill before the triggers are installed.
LOCK TABLE "SampleBlock" IN SHARE ROW EXCLUSIVE MODE;

CREATE TABLE "LabSampleCustomerSearch" (
    "sampleBlockId" TEXT NOT NULL,
    "sheetId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "searchText" TEXT NOT NULL,
    "searchKey" TEXT NOT NULL,
    "phone" TEXT,
    "phoneKey" TEXT NOT NULL,
    "wechat" TEXT,
    "wechatNickname" TEXT,
    "note" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LabSampleCustomerSearch_pkey" PRIMARY KEY ("sampleBlockId", "role", "position"),
    CONSTRAINT "LabSampleCustomerSearch_sampleBlockId_fkey"
        FOREIGN KEY ("sampleBlockId") REFERENCES "SampleBlock"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE FUNCTION lab_sample_customer_search_rows(sample_inputs JSONB)
RETURNS TABLE (
    "role" TEXT, "position" INTEGER, "name" TEXT, "searchText" TEXT, "searchKey" TEXT, "phone" TEXT, "phoneKey" TEXT,
    "wechat" TEXT, "wechatNickname" TEXT, "note" TEXT
)
LANGUAGE SQL IMMUTABLE
AS $$
    SELECT field.role, row_number() OVER (PARTITION BY field.role)::integer,
           btrim(contact.name), search.text,
           -- Hex keys give pg_trgm indexable characters even in a database with C collation.
           encode(convert_to(search.text, 'UTF8'), 'hex'),
           contact.phone, regexp_replace(coalesce(contact.phone, ''), '[^0-9]', '', 'g'),
           contact.wechat, contact.nickname, contact.note
    FROM (VALUES
        ('payer', sample_inputs ->> 'customerText', sample_inputs -> 'customers'),
        ('recipient', sample_inputs ->> 'recipientCustomerText', sample_inputs -> 'recipientCustomers')
    ) field(role, names, snapshots)
    CROSS JOIN LATERAL (
        WITH snapshots AS (
            SELECT item ->> 'name' AS name, item ->> 'phone' AS phone, item ->> 'wechat' AS wechat,
                   item ->> 'wechatNickname' AS nickname, item ->> 'note' AS note
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(field.snapshots) = 'array' THEN field.snapshots END) item
        )
        SELECT name, phone, wechat, nickname, note FROM snapshots
        UNION ALL
        SELECT entry, NULL, NULL, NULL, NULL
        FROM unnest(string_to_array(translate(field.names, '、' || chr(10), ',,'), ',')) entry
        WHERE NOT EXISTS (
            SELECT 1 FROM snapshots WHERE lower(btrim(snapshots.name)) = lower(btrim(entry))
        )
    ) contact(name, phone, wechat, nickname, note)
    CROSS JOIN LATERAL (
        SELECT lower(concat_ws(chr(10), btrim(contact.name), contact.wechat, contact.nickname))
    ) search(text)
    WHERE btrim(contact.name) <> '';
$$;

INSERT INTO "LabSampleCustomerSearch" (
    "sampleBlockId", "sheetId", "updatedAt",
    "role", "position", "name", "searchText", "searchKey", "phone", "phoneKey", "wechat", "wechatNickname", "note"
)
SELECT block.id, block."sheetId", block."updatedAt", entry.*
FROM "SampleBlock" block
CROSS JOIN LATERAL lab_sample_customer_search_rows(block.inputs) entry;

CREATE INDEX "LabSampleCustomerSearch_sheetId_idx" ON "LabSampleCustomerSearch"("sheetId");
CREATE INDEX "LabSampleCustomerSearch_searchKey_idx" ON "LabSampleCustomerSearch" USING GIN ("searchKey" gin_trgm_ops);
CREATE INDEX "LabSampleCustomerSearch_phoneKey_idx" ON "LabSampleCustomerSearch" USING GIN ("phoneKey" gin_trgm_ops);
CREATE STATISTICS lab_sample_customer_search_contact_count (ndistinct)
    ON "role", "name", "phone", "wechat", "wechatNickname", "note", "phoneKey"
    FROM "LabSampleCustomerSearch";
ANALYZE "LabSampleCustomerSearch";

CREATE FUNCTION sync_lab_sample_customer_search() RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF OLD."sheetId" = NEW."sheetId" AND
           ROW(OLD.inputs -> 'customerText', OLD.inputs -> 'customers', OLD.inputs -> 'recipientCustomerText', OLD.inputs -> 'recipientCustomers')
           IS NOT DISTINCT FROM
           ROW(NEW.inputs -> 'customerText', NEW.inputs -> 'customers', NEW.inputs -> 'recipientCustomerText', NEW.inputs -> 'recipientCustomers')
        THEN
            RETURN NEW;
        END IF;
        DELETE FROM "LabSampleCustomerSearch" WHERE "sampleBlockId" = NEW.id;
    END IF;

    INSERT INTO "LabSampleCustomerSearch" (
        "sampleBlockId", "sheetId", "updatedAt",
        "role", "position", "name", "searchText", "searchKey", "phone", "phoneKey", "wechat", "wechatNickname", "note"
    )
    SELECT NEW.id, NEW."sheetId", NEW."updatedAt", entry.*
    FROM lab_sample_customer_search_rows(NEW.inputs) entry;

    RETURN NEW;
END;
$$;

CREATE TRIGGER lab_sample_customer_search_sync
AFTER INSERT OR UPDATE OF "inputs", "sheetId" ON "SampleBlock"
FOR EACH ROW EXECUTE FUNCTION sync_lab_sample_customer_search();

COMMIT;
