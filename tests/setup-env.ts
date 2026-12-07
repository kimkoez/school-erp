import "dotenv/config";
// Integration tests always run against the dedicated test database, never the dev/prod one.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://erp:erp_dev@localhost:5432/school_erp_test";
process.env.STORAGE_LOCAL_DIR = "/tmp/school-erp-test-storage";
