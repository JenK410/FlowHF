// The logical D1 binding is declared in .openai/hosting.json. Runtime presence
// is still checked by getDb(); declarations are not an authorization mechanism.
declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
  }
}
