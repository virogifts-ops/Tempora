
const enc = new TextEncoder();
const decode64 = value => Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4)), c=>c.charCodeAt(0));
const encode64 = bytes => { let raw=""; for(let i=0;i<bytes.length;i+=0x8000) raw+=String.fromCharCode(...bytes.subarray(i,i+0x8000)); return btoa(raw).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,""); };
const concatBytes = (...parts) => { const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0)); let offset=0; for(const part of parts){out.set(part,offset);offset+=part.length;} return out; };
const hkdfInfo = (label,...context) => concatBytes(enc.encode(label),new Uint8Array([0]),...context);
async function deriveHkdf(input,salt,info,length) {
  const key=await crypto.subtle.importKey("raw",input,"HKDF",false,["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt,info},key,length));
}
async function encryptWebPush(payload,subscription) {
  const clientRaw=decode64(subscription.keys.p256dh), auth=decode64(subscription.keys.auth);
  if(clientRaw.length!==65 || clientRaw[0]!==4 || auth.length<16) throw new Error("Invalid subscription keys");
  if(payload.length>3993) throw new Error("Push payload exceeds 3993 bytes");
  const clientKey=await crypto.subtle.importKey("raw",clientRaw,{name:"ECDH",namedCurve:"P-256"},false,[]);
  const serverPair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const serverRaw=new Uint8Array(await crypto.subtle.exportKey("raw",serverPair.publicKey));
  const shared=new Uint8Array(await crypto.subtle.deriveBits({name:"ECDH",public:clientKey},serverPair.privateKey,256));
  const ikm=await deriveHkdf(shared,auth,hkdfInfo("WebPush: info",clientRaw,serverRaw),256);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const ikmKey=await crypto.subtle.importKey("raw",ikm,"HKDF",false,["deriveBits","deriveKey"]);
  const cek=await crypto.subtle.deriveKey({name:"HKDF",hash:"SHA-256",salt,info:hkdfInfo("Content-Encoding: aes128gcm")},ikmKey,{name:"AES-GCM",length:128},false,["encrypt"]);
  const nonce=await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt,info:hkdfInfo("Content-Encoding: nonce")},ikmKey,96);
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce},cek,concatBytes(payload,new Uint8Array([2]))));
  const header=new Uint8Array(86); header.set(salt,0); new DataView(header.buffer).setUint32(16,4096,false); header[20]=65; header.set(serverRaw,21);
  return concatBytes(header,ciphertext);
}
async function createVapidJwt(endpoint,env) {
  const url=new URL(endpoint), now=Math.floor(Date.now()/1000);
  const publicRaw=decode64(env.VAPID_PUBLIC_KEY), privateRaw=decode64(env.VAPID_PRIVATE_KEY);
  if(publicRaw.length!==65 || publicRaw[0]!==4 || privateRaw.length!==32) throw new Error("Invalid VAPID key configuration");
  const header=encode64(enc.encode(JSON.stringify({typ:"JWT",alg:"ES256"})));
  const claims=encode64(enc.encode(JSON.stringify({aud:url.origin,exp:now+43200,sub:env.VAPID_SUBJECT})));
  const signingKey=await crypto.subtle.importKey("jwk",{kty:"EC",crv:"P-256",x:encode64(publicRaw.slice(1,33)),y:encode64(publicRaw.slice(33,65)),d:encode64(privateRaw),ext:true},{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const unsigned=header+"."+claims;
  const signature=new Uint8Array(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},signingKey,enc.encode(unsigned)));
  return unsigned+"."+encode64(signature);
}
async function sendPushNotification(subscription,payload,env) {
  const endpoint=new URL(subscription.endpoint);
  if(endpoint.protocol!=="https:" || !/(^|\.)push\.apple\.com$|(^|\.)fcm\.googleapis\.com$|(^|\.)push\.services\.mozilla\.org$|(^|\.)notify\.windows\.com$/.test(endpoint.hostname)) throw new Error("Unsupported push endpoint");
  const jwt=await createVapidJwt(subscription.endpoint,env);
  const encrypted=await encryptWebPush(enc.encode(JSON.stringify(payload)),subscription);
  const result=await fetch(subscription.endpoint,{method:"POST",headers:{Authorization:"vapid t="+jwt+", k="+env.VAPID_PUBLIC_KEY,"Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream",TTL:"3600",Urgency:"high"},body:encrypted,signal:AbortSignal.timeout(15000)});
  if(result.status===404 || result.status===410) return false;
  if(!result.ok) throw new Error("Push service returned HTTP "+result.status);
  return true;
}


const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", ...headers }
});
const cors = (request, env) => {
  const origin = request.headers.get("Origin") || "";
  const allowed = env.ALLOWED_ORIGIN || "https://virogifts-ops.github.io";
  return origin === allowed ? {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Device-Id",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  } : {};
};
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const hash = async value => b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
const validId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{20,80}$/.test(value);
const validToken = value => typeof value === "string" && value.length >= 32 && value.length <= 200;
const bodyJson = async request => {
  try { return await request.json(); } catch { return null; }
};
async function authenticate(request, env) {
  const id = request.headers.get("X-Device-Id") || "";
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!validId(id) || !validToken(token)) return null;
  const row = await env.DB.prepare("SELECT token_hash FROM devices WHERE id = ?").bind(id).first();
  if (!row || row.token_hash !== await hash(token)) return null;
  return id;
}
function response(request, env, data, status = 200) {
  return json(data, status, cors(request, env));
}
export default {
  async fetch(request, env) {
    const headers = cors(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    if (url.pathname === "/api/config" && request.method === "GET") {
      return response(request, env, { vapidPublicKey: env.VAPID_PUBLIC_KEY || "" });
    }
    if (url.pathname === "/api/health" && request.method === "GET") {
      try {
        if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) throw new Error("VAPID configuration is incomplete");
        await createVapidJwt("https://web.push.apple.com/", env);
        await env.DB.prepare("SELECT 1 AS ok").first();
        return response(request, env, { ok: true, vapid: "ready", database: "ready" });
      } catch (error) {
        console.error("Health check failed", String(error?.message || error));
        return response(request, env, { ok: false, error: String(error?.message || error) }, 500);
      }
    }
    if (url.pathname === "/api/register" && request.method === "POST") {
      const body = await bodyJson(request);
      if (!body || !validId(body.deviceId) || !validToken(body.token) || !body.subscription?.endpoint || !body.subscription?.keys?.p256dh || !body.subscription?.keys?.auth) {
        return response(request, env, { error: "Invalid registration" }, 400);
      }
      let endpoint;
      try { endpoint = new URL(body.subscription.endpoint); } catch { return response(request, env, { error: "Invalid push endpoint" }, 400); }
      if (endpoint.protocol !== "https:" || !/((^|\.)push\.apple\.com$|(^|\.)fcm\.googleapis\.com$|(^|\.)push\.services\.mozilla\.com$|(^|\.)notify\.windows\.com$)/.test(endpoint.hostname)) {
        return response(request, env, { error: "Unsupported push service" }, 400);
      }
      const tokenHash = await hash(body.token);
      const existing = await env.DB.prepare("SELECT token_hash FROM devices WHERE id = ?").bind(body.deviceId).first();
      if (existing && existing.token_hash !== tokenHash) return response(request, env, { error: "Device is already registered" }, 409);
      await env.DB.prepare("INSERT INTO devices (id, token_hash, subscription_json, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET subscription_json=excluded.subscription_json")
        .bind(body.deviceId, tokenHash, JSON.stringify(body.subscription), Date.now()).run();
      return response(request, env, { ok: true });
    }
    if (url.pathname === "/api/sync" && request.method === "POST") {
      const deviceId = await authenticate(request, env);
      if (!deviceId) return response(request, env, { error: "Unauthorised device" }, 401);
      const body = await bodyJson(request);
      if (!body || !Array.isArray(body.events) || body.events.length > 500) return response(request, env, { error: "Invalid event list" }, 400);
      const now = Date.now();
      const events = body.events.filter(e => e && typeof e.id === "string" && e.id.length <= 100 &&
        typeof e.title === "string" && e.title.trim() && e.title.length <= 100 &&
        Number.isFinite(e.dueAt) && e.dueAt > now - 15 * 60 * 1000 && e.dueAt < now + 8 * 86400000);
      // Reconcile rather than delete/recreate: unchanged events retain their
      // sent state, while changed/new events become pending again.
      const statements = [];
      if (events.length) {
        const placeholders = events.map(() => "?").join(", ");
        statements.push(env.DB.prepare(`DELETE FROM events WHERE device_id = ? AND event_id NOT IN (${placeholders})`)
          .bind(deviceId, ...events.map(event => event.id)));
      } else {
        statements.push(env.DB.prepare("DELETE FROM events WHERE device_id = ?").bind(deviceId));
      }
      for (const event of events) statements.push(
        env.DB.prepare("INSERT INTO events (device_id, event_id, title, due_at, status, attempts, next_attempt_at) VALUES (?, ?, ?, ?, 'pending', 0, ?) ON CONFLICT(device_id, event_id) DO UPDATE SET title=excluded.title, due_at=excluded.due_at, status=CASE WHEN events.title != excluded.title OR events.due_at != excluded.due_at THEN 'pending' ELSE events.status END, attempts=CASE WHEN events.title != excluded.title OR events.due_at != excluded.due_at THEN 0 ELSE events.attempts END, next_attempt_at=CASE WHEN events.title != excluded.title OR events.due_at != excluded.due_at THEN excluded.next_attempt_at ELSE events.next_attempt_at END")
          .bind(deviceId, event.id, event.title.trim(), Math.round(event.dueAt), now)
      );
      await env.DB.batch(statements);
      return response(request, env, { ok: true, scheduled: events.length });
    }
    if (url.pathname === "/api/unregister" && request.method === "POST") {
      const deviceId = await authenticate(request, env);
      if (!deviceId) return response(request, env, { error: "Unauthorised device" }, 401);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM events WHERE device_id = ?").bind(deviceId),
        env.DB.prepare("DELETE FROM devices WHERE id = ?").bind(deviceId)
      ]);
      return response(request, env, { ok: true });
    }
    return response(request, env, { error: "Not found" }, 404);
  },
  async scheduled(controller, env) {
    const now = Date.now();
    const due = await env.DB.prepare(
      "SELECT e.device_id, e.event_id, e.title, d.subscription_json FROM events e JOIN devices d ON d.id=e.device_id WHERE (e.status='pending' OR (e.status='sending' AND e.next_attempt_at <= ?)) AND e.due_at <= ? AND e.next_attempt_at <= ? AND e.attempts < 5 ORDER BY e.due_at LIMIT 100"
    ).bind(now - 120000, now, now).all();
    for (const event of due.results || []) {
      const claim = await env.DB.prepare("UPDATE events SET status='sending', next_attempt_at=? WHERE device_id=? AND event_id=? AND (status='pending' OR (status='sending' AND next_attempt_at <= ?))")
        .bind(now + 120000, event.device_id, event.event_id, now).run();
      if (!claim.meta?.changes) continue;
      try {
        const accepted = await sendPushNotification(
          JSON.parse(event.subscription_json),
          { title: "Tempora: time's up", body: event.title, url: `./?event=${encodeURIComponent(event.event_id)}`, tag: `tempora-${event.event_id}` },
          env
        );
        if (accepted) {
          await env.DB.prepare("UPDATE events SET status='sent' WHERE device_id=? AND event_id=?").bind(event.device_id, event.event_id).run();
        } else {
          await env.DB.batch([
            env.DB.prepare("DELETE FROM events WHERE device_id=?").bind(event.device_id),
            env.DB.prepare("DELETE FROM devices WHERE id=?").bind(event.device_id)
          ]);
        }
      } catch (error) {
        console.error("Push send failed", { deviceId: event.device_id, eventId: event.event_id, message: String(error?.message || error) });
        await env.DB.prepare("UPDATE events SET status='pending', attempts=attempts+1, next_attempt_at=? WHERE device_id=? AND event_id=?")
          .bind(now + 60000 * 2 ** 1, event.device_id, event.event_id).run();
      }
    }
  }
};
