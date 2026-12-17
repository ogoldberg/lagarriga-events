// POST /api/submit. Accepted suggestions wait in a private store for the daily ingester.
// A resend with the same idempotency id from the same IP replaces the stored record when the
// event fields changed (the visitor edited the form after a timeout), so the latest request wins;
// a resend with the same fields records its receipt time, so an earlier request cannot win later.
import { randomBytes } from "node:crypto";
import { checkBotId } from "botid/server";
import { BlobPreconditionFailedError, get, list, put } from "@vercel/blob";
import {
  addDays, IDEMPOTENCY_ID, sameSubmittedEvent, sha256, SUBMISSION_EVENT_FIELDS as EVENT_FIELDS, submissionPath,
  SUBMISSIONS_PREFIX, SUBMIT_DEADLINE_MS, todayMadrid, validMadridTime,
} from "../ingest/lib.mjs";

// Keep in sync with the canonical names in public/index.html (covered by the page test).
export const submissionTowns = [
  "La Garriga", "Granollers", "Cardedeu", "Les Franqueses del Vallès", "L'Ametlla del Vallès",
  "Figaró-Montmany", "Canovelles", "Lliçà d'Amunt", "Sant Feliu de Codines", "Sant Antoni de Vilamajor",
  "Santa Eulàlia de Ronçana", "Tagamanent", "Fogars de Montclús", "Viladrau", "Espinelves", "Arbúcies",
  "Abrera", "L'Hospitalet de Llobregat", "Barcelona", "Montseny", "Cànoves i Samalús", "Bigues i Riells del Fai",
];

const MAX_BYTES = 8192;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TAG_NAMES = "a|b|i|p|div|span|script|style|img|iframe|br|strong|em|u|ul|ol|li|h[1-6]|table|form|input|link|meta|svg|object|embed";
const ATTRIBUTE = String.raw`\s+[a-z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>\x60]+))?`;
const HTML_TAG = new RegExp(String.raw`</?(?:${TAG_NAMES})(?:${ATTRIBUTE})*\s*/?>`, "i");
const OTHER_MARKUP = /<!--[\s\S]*?-->|<!doctype\s+[^>]*>|\bon\w+\s*=/i;
const LANGS = ["en", "ca", "es"];
const errors = {
  method: [405, "Use POST.", "Fes servir POST.", "Usa POST."],
  type: [415, "Send the form as JSON.", "Envia el formulari en format JSON.", "Envía el formulario en formato JSON."],
  size: [413, "The submission is too large.", "La proposta és massa llarga.", "La propuesta es demasiado larga."],
  body: [400, "The form data is invalid.", "Les dades del formulari no són vàlides.", "Los datos del formulario no son válidos."],
  bot: [403, "We could not verify this submission. Try reloading the page.", "No hem pogut verificar la proposta. Torna a carregar la pàgina.", "No hemos podido verificar la propuesta. Vuelve a cargar la página."],
  timing: [400, "Wait a few seconds before sending. If the form has been open for a day, reopen it.", "Espera uns segons abans d’enviar la proposta. Si fa un dia que tens obert el formulari, torna’l a obrir.", "Espera unos segundos antes de enviar la propuesta. Si el formulario lleva abierto un día, vuelve a abrirlo."],
  title: [400, "Enter an event name of 3 to 120 characters.", "Escriu un nom de 3 a 120 caràcters.", "Escribe un nombre de 3 a 120 caracteres."],
  date: [400, "Choose a date between today and 365 days from now.", "Tria una data entre avui i d’aquí a 365 dies.", "Elige una fecha entre hoy y dentro de 365 días."],
  time: [400, "Use valid times and make sure the end is after the start.", "Introdueix hores vàlides i posa l’hora de fi després de la d’inici.", "Introduce horas válidas y pon la hora de fin después de la de inicio."],
  town: [400, "Choose one of the towns in the list.", "Tria un dels municipis de la llista.", "Elige uno de los municipios de la lista."],
  venue: [400, "Enter a venue or address of 3 to 160 characters.", "Escriu un lloc o una adreça de 3 a 160 caràcters.", "Escribe un lugar o una dirección de 3 a 160 caracteres."],
  description: [400, "Enter a description of 20 to 1500 characters with up to 3 links.", "Escriu una descripció de 20 a 1500 caràcters amb un màxim de 3 enllaços.", "Escribe una descripción de 20 a 1500 caracteres con un máximo de 3 enlaces."],
  html: [400, "Use plain text without HTML tags.", "Fes servir text sense etiquetes HTML.", "Usa texto sin etiquetas HTML."],
  link: [400, "Enter a single HTTP or HTTPS link.", "Introdueix un sol enllaç HTTP o HTTPS.", "Introduce un único enlace HTTP o HTTPS."],
  ipCap: [429, "Too many proposals from this network are pending today. Try again later.", "Avui hi ha massa propostes pendents d’aquesta xarxa. Torna-ho a provar més tard.", "Hoy hay demasiadas propuestas pendientes de esta red. Vuelve a intentarlo más tarde."],
  pending: [503, "too many pending submissions, try later", "Hi ha massa propostes pendents. Torna-ho a provar més tard.", "Hay demasiadas propuestas pendientes. Vuelve a intentarlo más tarde."],
  config: [500, "submissions are not configured", "submissions are not configured", "submissions are not configured"],
  conflict: [409, "This form was sent twice at the same moment with different details. Reload the page and check your event before sending again.", "Aquest formulari s’ha enviat dues vegades al mateix moment amb dades diferents. Torna a carregar la pàgina i revisa l’activitat abans de tornar-la a enviar.", "Este formulario se ha enviado dos veces en el mismo momento con datos distintos. Vuelve a cargar la página y revisa la actividad antes de enviarla de nuevo."],
  unavailable: [503, "Submissions are temporarily unavailable. Try again later.", "Ara mateix no es poden enviar propostes. Torna-ho a provar més tard.", "Ahora mismo no se pueden enviar propuestas. Vuelve a intentarlo más tarde."],
};

async function readJson(req) {
  if (Number(req.headers.get("content-length")) > MAX_BYTES) return { error: "size" };
  const chunks = [];
  let size = 0;
  if (req.body) {
    for await (const chunk of req.body) {
      size += chunk.byteLength;
      if (size > MAX_BYTES) return { error: "size" };
      chunks.push(chunk);
    }
  }
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "body" };
  return { body };
}

function eventFields(body, today) {
  const values = {};
  for (const key of EVENT_FIELDS) {
    if (body[key] != null && typeof body[key] !== "string") return { error: "body" };
    const text = body[key] || "";
    values[key] = (key === "description" ? text.replace(/[\r\n\t]+/g, " ") : text)
      .replace(/\p{Cc}/gu, "").trim();
  }
  const { title, date, timeStart, timeEnd, town, venue, description, link } = values;
  if (Object.values(values).some(value => HTML_TAG.test(value) || OTHER_MARKUP.test(value))) return { error: "html" };
  if (title.length < 3 || title.length > 120) return { error: "title" };
  if (!DATE.test(date) || date < today || date > addDays(today, 365) ||
      new Date(date + "T00:00:00Z").toJSON()?.slice(0, 10) !== date) return { error: "date" };
  if ([timeStart, timeEnd].some(t => t && (!TIME.test(t) || !validMadridTime(`${date}T${t}:00`))) ||
      (timeStart && timeEnd && timeEnd <= timeStart)) return { error: "time" };
  if (!submissionTowns.includes(town)) return { error: "town" };
  if (venue.length < 3 || venue.length > 160) return { error: "venue" };
  const urls = description.match(/\b(?:[a-z][a-z0-9+.-]*:\/\/(?:www\.)?|www\.)(?=[^\s<])/gi) || [];
  if (description.length < 20 || description.length > 1500 || urls.length > 3) return { error: "description" };
  if (link) {
    if (!/^https?:\/\/[^\s\\]+$/i.test(link) || !URL.canParse(link)) return { error: "link" };
    const url = new URL(link);
    if (url.username || url.password) return { error: "link" };
  }
  return { values };
}

// A snapshot of pending records. Cleanup frees space, and simultaneous
// requests can see the same counts before either write is visible.
async function queueStatus(pathname, ipHash, today, token) {
  const legacyPrefix = `${SUBMISSIONS_PREFIX}${today}/${ipHash}-`;
  const ipPrefix = `${SUBMISSIONS_PREFIX}${ipHash}/`;
  let pending = 0;
  let daily = 0;
  let cursor;
  do {
    const page = await list({ prefix: SUBMISSIONS_PREFIX, cursor, token });
    for (const blob of page.blobs) {
      if (blob.pathname === pathname) return "saved";
      if (blob.pathname.startsWith(legacyPrefix) ||
          (blob.pathname.startsWith(ipPrefix) && todayMadrid(blob.uploadedAt) === today)) daily++;
    }
    pending += page.blobs.length;
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  if (daily >= 5) return "ipCap";
  if (pending >= 200) return "pending";
  return null;
}

const newId = now => `sub-${todayMadrid(now).replaceAll("-", "")}-${randomBytes(4).toString("hex")}`;

// The record already stored under this IP and idempotency id. Same event fields: keep the record
// (id, revises, fields) and only advance its receipt order (updatedAt) to this request's. Different:
// overwrite it with the new fields under a new id, keeping receivedAt and listing the earlier ids in
// `revises`. The ingester may already have read (or even published) the earlier version, whose
// calendar source is submission:<old id>; the new id makes the edit a submission of its own that is
// drafted and reviewed again, and lets the ingester's cleanup tell the edit from the version it read.
// This replaces one pending record, so it does not count against the per-IP or pending caps.
//
// Requests are ordered by the time the server received them (`now`, taken when the handler starts,
// before the body is read or BotID is awaited), which every stored version
// records (updatedAt, or receivedAt for the first one). A request received before the stored version
// (an original create that stalled while a later edit was stored and acknowledged) changes nothing.
// A request received in the same millisecond as the stored version, with different fields, has an
// ambiguous order: it changes nothing and gets a 409 (ReceiptConflict), so a version already stored
// and acknowledged is never silently replaced.
// The write is conditional on the version read (its etag); if another request wrote in between,
// read again and compare with that one.
class ReceiptConflict extends Error {}

async function replaceIfEdited(pathname, values, lang, now, token) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const result = await get(pathname, { access: "private", useCache: false, token });
    if (!result || result.statusCode !== 200 || !result.stream || !result.blob?.etag)
      throw new Error(`could not read ${pathname}`);
    const stored = JSON.parse(await new Response(result.stream).text());
    const storedAt = Date.parse(stored.updatedAt ?? stored.receivedAt);
    if (!(storedAt <= now.getTime())) return;
    const same = sameSubmittedEvent(stored, values);
    if (storedAt === now.getTime()) {
      if (same) return;
      throw new ReceiptConflict(`${pathname} holds other fields received at the same millisecond`);
    }
    const { id, receivedAt, ipHash, idempotencyId } = stored;
    const revises = [...(Array.isArray(stored.revises) ? stored.revises : []), id];
    // Same fields: the same submission (id, history, language) re-stamped with this receipt time, so
    // a request received before this one and still in flight cannot replace it afterwards.
    const submission = same
      ? { ...stored, updatedAt: now.toISOString() }
      : { id: newId(now), revises, receivedAt, ipHash, lang, idempotencyId, ...values, updatedAt: now.toISOString() };
    try {
      await put(pathname, JSON.stringify(submission), {
        access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: true,
        ifMatch: result.blob.etag, token,
      });
      return;
    } catch (err) {
      if (!(err instanceof BlobPreconditionFailedError)) throw err;
    }
  }
  throw new Error(`${pathname} kept changing while it was being replaced`);
}

function json(body, status = 200) {
  const headers = { "Cache-Control": "no-store" };
  if (status === 405) headers.Allow = "POST";
  return Response.json(body, { status, headers });
}

async function submit(req) {
  // The receipt time orders this request against others with the same id (see replaceIfEdited).
  // Take it before any await, so a request that stalls in BotID or while its body is read is not
  // treated as newer than an edit stored in the meantime.
  const now = new Date();
  const language = (req.headers.get("accept-language") || "").slice(0, 2).toLowerCase();
  const fail = key => {
    const [status, ...messages] = errors[key];
    return json({ error: messages[LANGS.indexOf(language)] || messages[0] }, status);
  };
  if (req.method !== "POST") return fail("method");
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") || "")) return fail("type");
  let data;
  try {
    data = await readJson(req);
  } catch {
    return fail("body");
  }
  if (data.error) return fail(data.error);
  const { body } = data;
  const { idempotencyId } = body;
  if (typeof idempotencyId !== "string" || !IDEMPOTENCY_ID.test(idempotencyId)) return fail("body");

  try {
    const bot = await checkBotId({ advancedOptions: { checkLevel: "basic", headers: Object.fromEntries(req.headers) } });
    if (bot.isBot) return fail("bot");
    if (body.website != null && body.website !== "") return json({ ok: true });

    const t = typeof body.t === "string" && /^\d+$/.test(body.t) ? Number(body.t) : body.t;
    const age = now.getTime() - t;
    if (!Number.isSafeInteger(t) || age < 3000 || age > 864e5) return fail("timing");
    const today = todayMadrid(now);
    const fields = eventFields(body, today);
    if (fields.error) return fail(fields.error);

    const { BLOB_READ_WRITE_TOKEN: token, SUBMIT_SALT: salt } = process.env;
    if (!token || !salt) return fail("config");
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
    const ipHash = sha256(salt + ip).slice(0, 12);
    const pathname = submissionPath(ipHash, idempotencyId);
    const lang = LANGS.includes(body.lang) ? body.lang : LANGS.includes(language) ? language : "en";
    const status = await queueStatus(pathname, ipHash, today, token);
    if (status === "saved") {
      await replaceIfEdited(pathname, fields.values, lang, now, token);
      return json({ ok: true });
    }
    if (status) return fail(status);

    const submission = { id: newId(now), receivedAt: now.toISOString(), ipHash, lang, idempotencyId, ...fields.values };
    // No record to compare with: either none was ever stored, or cleanup deleted it. Cleanup deletes a
    // record only RECEIPT_HOLD_MS after its last receipt (lib.mjs), so a request received before that
    // receipt is past SUBMIT_DEADLINE_MS by then and must not create: it would bring back a version
    // that a later, acknowledged request superseded.
    if (Date.now() - now.getTime() > SUBMIT_DEADLINE_MS) return fail("unavailable");
    try {
      await put(pathname, JSON.stringify(submission), {
        access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: false, token,
      });
    } catch (err) {
      // Another request may have stored the same id since the queue was listed.
      const { blobs } = await list({ prefix: pathname, limit: 1, token });
      if (!blobs.some(blob => blob.pathname === pathname)) throw err;
      await replaceIfEdited(pathname, fields.values, lang, now, token);
    }
    return json({ ok: true });
  } catch (err) {
    return fail(err instanceof ReceiptConflict ? "conflict" : "unavailable");
  }
}

export default { fetch: submit };
