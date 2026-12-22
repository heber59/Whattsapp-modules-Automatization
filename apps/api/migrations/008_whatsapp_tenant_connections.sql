ALTER TABLE app.whatsapp_channels
  ADD COLUMN waba_id text CHECK (waba_id ~ '^[0-9]{5,30}$'),
  ADD COLUMN encrypted_access_token text,
  ADD CONSTRAINT whatsapp_connection_credentials CHECK (
    (waba_id IS NULL AND encrypted_access_token IS NULL) OR
    (waba_id IS NOT NULL AND encrypted_access_token IS NOT NULL)
  );
CREATE INDEX whatsapp_channels_waba_idx ON app.whatsapp_channels(waba_id) WHERE waba_id IS NOT NULL;
-- Scope callbacks by phone, not only an external provider message ID.
ALTER TABLE app.whatsapp_status_events ADD COLUMN phone_number_id text;
UPDATE app.whatsapp_status_events e SET phone_number_id=o.phone_number_id
FROM app.whatsapp_outbox o WHERE e.message_id=o.provider_message_id;
-- Preserve historical unmatched records, but never resolve them into a tenant.
UPDATE app.whatsapp_status_events SET phone_number_id='legacy-unattributed' WHERE phone_number_id IS NULL;
ALTER TABLE app.whatsapp_status_events ALTER COLUMN phone_number_id SET NOT NULL;
ALTER TABLE app.whatsapp_status_events DROP CONSTRAINT whatsapp_status_events_pkey;
ALTER TABLE app.whatsapp_status_events ADD PRIMARY KEY(phone_number_id,message_id,status,event_at);
