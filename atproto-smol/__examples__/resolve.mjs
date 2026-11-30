import { createClient } from "@fujocoded/atproto-smol";

const repo = process.argv[2] ?? "fujocoded.bsky.social";
console.log(await createClient().resolve({ repo }));
