import { config } from 'dotenv';
import { getStorage, getStorageInfo } from '../src/modules/storage';

config({ path: '.env.local' });
config();

async function main() {
  const storage = getStorage();
  await storage.ensureReady();
  console.log(`storage ready: ${JSON.stringify(getStorageInfo())}`);
}

main().catch((error) => {
  console.error('storage init failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
