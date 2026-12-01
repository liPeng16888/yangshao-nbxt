import { Prisma } from '@prisma/client'
import { businessDateInBeijing } from '../common/date'

export type CustomerSuggestion = {
  id: string
  name: string
  phone?: string
  wechat?: string
  wechatNickname?: string
  note?: string
  updatedAt?: Date
}

export function customerSuggestionsQuery(ownerId: string, role: 'payer' | 'recipient', keyword: string, canViewHistory: boolean) {
  const dateScope = canViewHistory ? Prisma.empty : Prisma.sql`AND sheet.date = ${businessDateInBeijing()}`
  const phone = /^[\d\s()+-]+$/.test(keyword) ? keyword.replace(/\D/g, '') : ''
  const phoneMatch = phone ? Prisma.sql`OR entry."phoneKey" LIKE ${`%${phone}%`}` : Prisma.empty
  const phoneRecheck = phone ? Prisma.sql`OR strpos(entry."phoneKey", ${phone}) > 0` : Prisma.empty
  return Prisma.sql`
    WITH search AS (
      SELECT lower(${keyword}::text) AS keyword, ${phone}::text AS phone_keyword
    ), candidates AS (
      SELECT id, name, phone, wechat, "wechatNickname", null::text AS note,
             "updatedAt", null::text AS date, false AS same_role,
             regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') AS phone_key
      FROM "Customer"
      CROSS JOIN search
      WHERE "frontendUserId" = ${ownerId} AND (
        strpos(lower(name), search.keyword) > 0
        OR (search.phone_keyword <> '' AND strpos(regexp_replace(phone, '[^0-9]', '', 'g'), search.phone_keyword) > 0)
        OR strpos(lower(wechat), search.keyword) > 0 OR strpos(lower("wechatNickname"), search.keyword) > 0
      )
      UNION ALL
      SELECT '', entry.name, entry.phone, entry.wechat, entry."wechatNickname", entry.note,
             max(entry."updatedAt"), max(sheet.date), entry.role = ${role}, entry."phoneKey"
      FROM "LabSheet" sheet
      JOIN "LabSampleCustomerSearch" entry ON entry."sheetId" = sheet.id
      WHERE sheet."frontendUserId" = ${ownerId} ${dateScope}
        AND (entry."searchKey" LIKE '%' || encode(convert_to(lower(${keyword}::text), 'UTF8'), 'hex') || '%' ${phoneMatch})
      GROUP BY entry.role, entry.name, entry.phone, entry.wechat, entry."wechatNickname", entry.note, entry."phoneKey"
      HAVING (strpos(min(entry."searchText"), lower(${keyword}::text)) > 0 ${phoneRecheck})
    ), matches AS (
      SELECT candidates.*, lower(btrim(name)) AS name_key, CASE
        WHEN lower(btrim(name)) = search.keyword OR (search.phone_keyword <> '' AND phone_key = search.phone_keyword) THEN 0
        WHEN starts_with(lower(btrim(name)), search.keyword) THEN 1
        WHEN search.phone_keyword <> '' AND strpos(phone_key, search.phone_keyword) > 0 THEN 1
        ELSE 2
      END AS rank
      FROM candidates CROSS JOIN search
    ), ranked AS (
      SELECT *, row_number() OVER (
        PARTITION BY name_key, phone_key
        ORDER BY (id <> '') DESC, same_role DESC, date DESC NULLS LAST, "updatedAt" DESC, name, phone
      ) AS duplicate,
      bool_or(phone_key <> '') OVER (PARTITION BY name_key) AS has_phone,
      bool_or(same_role) OVER (PARTITION BY name_key, phone_key) AS preferred_role,
      max(date) OVER (PARTITION BY name_key, phone_key) AS last_used,
      min(rank) OVER (PARTITION BY name_key, phone_key) AS best_rank
      FROM matches
    )
    SELECT id, name, phone, wechat, "wechatNickname", note,
           CASE WHEN id <> '' THEN "updatedAt" END AS "updatedAt"
    FROM ranked
    WHERE duplicate = 1 AND (phone_key <> '' OR NOT has_phone)
    ORDER BY best_rank, preferred_role DESC, last_used DESC NULLS LAST, ranked."updatedAt" DESC, name_key, phone_key
    LIMIT 9
  `
}
