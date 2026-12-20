-- Invoked only by the deployment migrator after all schema changes.
GRANT SELECT, INSERT, UPDATE, DELETE ON users, sessions, bookings, "Aircraft", "Quote", "Charter", "Grounding" TO aerovia_app;
GRANT SELECT ON airports TO aerovia_app;
GRANT SELECT, INSERT ON "AdminEvent" TO aerovia_app;
