alter table public.external_source_records
  add column if not exists raw_source_payload_text text,
  add column if not exists source_http_status integer,
  add column if not exists source_etag text,
  add column if not exists source_last_modified text;

comment on column public.external_source_records.raw_source_payload_text is
  'Exact response body text where retained; JSONB raw_source_payload is parsed representation and may not preserve byte-for-byte formatting.';
comment on column public.external_source_records.raw_sha256 is
  'SHA-256 of exact upstream response body text when available; otherwise canonical serialized raw payload.';
