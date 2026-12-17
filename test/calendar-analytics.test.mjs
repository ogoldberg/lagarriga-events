import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const section = (start, end) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));

test("page views and clicks keep cookieless metrics without SDK URLs, campaigns or profile fields", () => {
  let config;
  // The init call sits inside the ?me opt-out wrapper; run just the call.
  vm.runInNewContext(section("posthog.init(", "});") + "});", { posthog: { init(_, options) { config = options; } } });
  assert.equal(config.cookieless_mode, "always");
  assert.equal(config.autocapture, false);
  assert.equal(config.disable_session_recording, true);
  for (const event of ["$pageview", "$pageleave", "searched"]) {
    const properties = {
      $host: "agendalagarriga.org", $raw_user_agent: "browser", token: "project", distinct_id: "$posthog_cookieless", $cookieless_mode: true,
      $process_person_profile: false, $timezone: "Europe/Madrid", language: "ca", results: 3,
      $current_url: "/?e=private", $referrer: "/private", $pathname: "/private",
      $initial_current_url: "/private", utm_source: "private", $set: { url: "private" }
    };
    const sent = config.before_send({event, properties, $set: { url: "private" }, $set_once: { page: "private" }});
    assert.equal(sent.event, event);
    assert.equal(sent.properties.results, 3);
    assert.equal(sent.properties.language, "ca");
    assert.equal(sent.properties.token, "project");
    assert.equal(sent.properties.$host, "agendalagarriga.org");
    assert.equal(sent.properties.$raw_user_agent, "browser");
    assert.equal(sent.properties.distinct_id, "$posthog_cookieless");
    assert.equal(sent.properties.$cookieless_mode, true);
    assert.equal(sent.properties.$process_person_profile, false);
    assert.equal(sent.properties.$timezone, "Europe/Madrid");
    assert.doesNotMatch(JSON.stringify(sent), /private/);
  }
});

test("calendar handlers never hand search, link, label or event text to the analytics SDK", () => {
  const calls = [], handlers = {};
  const posthog = { capture: (name, props) => calls.push([name, props]) };
  const ctx = vm.createContext({
    posthog, window: {posthog}, lang: "ca", location: {search: "?e=private", host: "localhost"},
    all: [{id:"private-event", title:"private-title", town:"Granollers"}], URLSearchParams,
    document: { addEventListener(type, cb) { handlers[type] = cb; }, querySelectorAll: () => [1,2] },
    $: selector => ({ value: "private-search", addEventListener(type, cb) { handlers[selector] = cb; } }),
    setTimeout: fn => fn(), clearTimeout() {}
  });
  vm.runInContext(section("const track =", "\n") + "\n" +
    section("const evCtx =", "\n\n") + "\n" + section("function openShared()", "const snap ="), ctx);
  handlers["#q"]();
  ctx.openShared();
  for (const href of ["https://private.test/private?q=private", "/private"]) {
    const link = {tagName:"A", host:"private.test", textContent:"private-label", id:"private-id",
      classList: { contains: () => false }, dataset: {id:"private-event"}, getAttribute: () => href,
      closest: selector => selector === "#submit-dialog" ? null : link};
    handlers.click({target: link});
  }
  assert.deepEqual(calls.map(([name]) => name), ["searched","shared_link_opened","outbound_link","ui_click"]);
  assert.equal(calls[0][1].results, 2);
  assert.equal(calls[1][1].found, false);
  assert.doesNotMatch(JSON.stringify(calls), /private/);
});

test("opening and sharing a valid link keeps its title and URL in the share sheet only", async () => {
  const calls = [], shares = [];
  const posthog = {capture: (name,props) => calls.push([name,props])};
  let share;
  const ctx = vm.createContext({
    posthog, window:{posthog}, lang:"en", location:{search:"?e=private-id"}, URLSearchParams,
    all:[{id:"private-id",title:"private-title",town:"Granollers",allDay:true}],
    document:{addEventListener(_,fn){share=fn;},querySelector:()=>({matches:()=>true,scrollIntoView(){}})},
    $:()=>({}), CSS:{escape:id=>id}, render(){}, shareURL:e=>"/?e="+e.id, ttl:e=>e.title,
    fmt:()=>"Friday", noon:()=>0, navigator:{share:async props=>shares.push(props)}
  });
  vm.runInContext(section("const track =", "\n") + "\n" +
    section('document.addEventListener("click", async ev => {', "// When neither") +
    section("const isClass =", "\n") + "\n" +
    section("function openShared()", "const snap ="),ctx);
  ctx.openShared();
  await share({target:{closest:()=>({dataset:{share:"private-id"}})}});
  assert.equal(shares[0].url,"/?e=private-id");
  assert.equal(shares[0].title,"private-title");
  assert.equal(calls[0][1].found,true);
  assert.equal(calls[1][0],"event_shared");
  assert.doesNotMatch(JSON.stringify(calls),/private/);
});
