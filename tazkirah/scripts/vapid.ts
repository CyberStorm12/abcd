/** Generates a VAPID key pair for web push. Paste the output into .env */
import { generateVAPIDKeys } from "web-push";

const k = generateVAPIDKeys();
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}\nVAPID_SUBJECT=mailto:you@example.com`);
