import { defineConfig } from '@neon/config/v1';

// PostgreSQL is included in every Neon branch. No other service is declared.
export default defineConfig({ auth: false });
