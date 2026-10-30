import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {createConnection} from 'node:net';
import {cloudCli,cloudSql,sqlLiteral as q} from './data/cloud.mjs';
for(const port of [3040,3041]){
 const listening=await new Promise(resolve=>{const socket=createConnection({host:'127.0.0.1',port});socket.setTimeout(1000);socket.once('connect',()=>{socket.destroy();resolve(true);});socket.once('error',()=>resolve(false));socket.once('timeout',()=>{socket.destroy();resolve(false);});});
 assert.equal(listening,false,'Stop the active browser fixture before cleaning interrupted identities');
}
const settings=JSON.parse(readFileSync('artifacts/local-env/auth.json','utf8'));
const users=cloudCli(['user','list','--nickname','G3 browser synthetic','--limit','100']);assert.ok(Array.isArray(users));
let cleaned=0;
for(const user of users){
 assert.equal(user.Description,'eclipsay-g3-browser-disposable');assert.match(user.Name,/^g3browser[a-f0-9]{16}$/);assert.equal(user.NickName,'G3 browser synthetic');
 const actorHash=createHmac('sha256',Buffer.from(settings.ECLIPSAY_AUTH_COOKIE_SECRET,'hex')).update('eclipsay-quota-actor-v1:user:'+user.Uid).digest('hex');
 cloudSql(`BEGIN; SELECT 1 FROM eclipsay_quota_private.gate WHERE singleton FOR UPDATE; DO $cleanup$ DECLARE r record; n integer; BEGIN FOR r IN SELECT kind,quota_day,sum(units)::integer AS units FROM eclipsay_quota_private.operations WHERE actor_hash=${q(actorHash)} AND state<>'released' GROUP BY kind,quota_day LOOP UPDATE eclipsay_quota_private.buckets SET used=used-r.units WHERE kind=r.kind AND quota_day=r.quota_day AND scope='global' AND used>=r.units; GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Owned quota cleanup mismatch'; END IF; END LOOP; END $cleanup$; DELETE FROM eclipsay_quota_private.operations WHERE actor_hash=${q(actorHash)}; DELETE FROM eclipsay_quota_private.buckets WHERE scope='user' AND actor_hash=${q(actorHash)}; DELETE FROM eclipsay_data.profiles WHERE owner_id=${q(user.Uid)}; DELETE FROM eclipsay_auth_private.sessions WHERE owner_id=${q(user.Uid)}; COMMIT;`);
 cloudCli(['user','delete',user.Uid]);cleaned++;
}
const report={suite:'g3-interrupted-browser-cleanup',passed:true,cleanedUsers:cleaned,verifiedAt:new Date().toISOString(),boundary:'Only exact synthetic nickname/description/username allowlist; owned rows and exact quota deltas cleaned before provider user deletion.'};
writeFileSync('artifacts/g3-background/browser/interrupted-cleanup.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
