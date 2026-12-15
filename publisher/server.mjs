import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile} from 'node:fs/promises';
import {gzipSync} from 'node:zlib';

const remote = 'https://github.com/petergene/thamesgame.git';
const exec = promisify(execFile);
const clients = new Set(), releases = new Map();
let active, dir, live;
async function git(...args) {
  return (await exec('git', args, {cwd:dir, timeout:15000, maxBuffer:16e6, encoding:'buffer',
    env:{PATH:process.env.PATH,GIT_TERMINAL_PROMPT:'0'}})).stdout;
}
export function allowed(path) {
  return /^(index\.html|world\.json|js\/[A-Za-z0-9_.-]+\.js)$/.test(path);
}
function asset(bytes, type, hash) {
  return {bytes, type, hash, compressed:gzipSync(bytes,{level:3})};
}
// Only a stylesheet or the text of an existing button can update in place.
// The rest of the document and the module/data manifest must match exactly.
export function patchFor(template,id){
  const styles=[...template.matchAll(/<style>([\s\S]*?)<\/style>/g)];
  if(styles.length!==1) return null;
  const buttons=[];
  const skeleton=template.replace(styles[0][0],()=>'<style></style>')
    .replace(/<button id="([\w-]+)">([^<&]*)<\/button>/g,(whole,name,label)=>{
      buttons.push([name,label]);
      return '<button id="'+name+'"></button>';
    });
  const shape=createHash('sha256').update(id).update(skeleton).digest('hex');
  return {shape,css:styles[0][1],buttons};
}
async function sync(){
  const start = performance.now();
  await git('fetch','--quiet','--no-tags','--depth=2',remote,'refs/heads/main');
  const sha = (await git('rev-parse','FETCH_HEAD')).toString().trim();
  if(active?.sha === sha) return;
  const entries = (await git('ls-tree','-r',sha)).toString().trim().split('\n');
  const files = new Map();
  for (const entry of entries) {
    const [info,path] = entry.split('\t');
    const [mode,kind,hash] = info.split(' ');
    if (!allowed(path) || kind!=='blob' || !/^100(644|755)$/.test(mode)) continue;
    const old = active?.files.get(path);
    const type = path==='index.html'?'text/html':path==='world.json'?'application/json':'text/javascript';
    files.set(path,old?.hash===hash ? old : asset(await git('cat-file','blob',hash),type,hash));
  }
  for(const path of ['index.html','world.json','js/main.js','js/three.module.min.js'])
    if(!files.has(path)) throw Error('Missing '+path);
  const key = createHash('sha256');
  for(const [path,file] of files) if(path!=='index.html') key.update(path+' '+file.hash);
  const id = key.digest('hex');
  const template = files.get('index.html').bytes.toString();
  if(!template.includes('<head>')) throw Error('Missing head');
  const patch=patchFor(template,id);
  const html = template.replace('<head>', '<head><base href="/assets/'+id+'/"><meta name="revision" data-shape="'+(patch?.shape||'')+'" content="'+sha+'"><script defer src="/live.js"></script>');
  const page = asset(Buffer.from(html),'text/html',sha);
  releases.delete(id);
  releases.set(id,files);
  if(releases.size>10) releases.delete(releases.keys().next().value);
  const event='data: '+JSON.stringify({sha,patch})+'\n\n';
  active = {sha,files,page,event};
  console.log('active',sha,Math.round(performance.now()-start),'ms');
  for(const res of clients) res.write(event);
}

// Coalesce concurrent pushes. Requests cannot choose a source, ref or file.
let syncing=false, pending=false, last=-Infinity;
async function refresh(){
  pending=true;
  if(syncing) return;
  syncing=true;
  while(pending){
    const delay=last+1000-performance.now();
    if(delay>0) await new Promise(r=>setTimeout(r,delay));
    pending=false;
    last=performance.now();
    try{await sync()}catch(e){console.error(e.message)}
  }
  syncing=false;
}
function serve(req,res){
  const path=req.url.split('?')[0];
  res.setHeader('Cache-Control','no-store');
  if(path==='/refresh' && req.method==='POST'){
    req.resume();
    refresh();
    return res.writeHead(202).end();
  }
  if(!['GET','HEAD'].includes(req.method)) return res.writeHead(405).end();
  if(!active) return res.writeHead(503).end();
  if(path==='/version') return res.end(active.sha);
  if(path==='/events' && req.method==='GET'){
    if(clients.size>=200) return res.writeHead(503).end();
    res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
    clients.add(res);
    res.on('close',()=>clients.delete(res));
    return res.write(active.event);
  }
  const match=path.match(/^\/assets\/([a-f0-9]{64})\/(.+)$/);
  const file = path==='/' || path==='/index.html' ? active.page : path==='/live.js' ? live :
    match && match[2]!=='index.html' && releases.get(match[1])?.get(match[2]);
  if(!file) return res.writeHead(404).end();
  if(match) res.setHeader('Cache-Control','public,max-age=31536000,immutable');
  res.setHeader('Content-Type',file.type+'; charset=utf-8');
  res.setHeader('Vary','Accept-Encoding');
  const gzip=/\bgzip\b/.test(req.headers['accept-encoding']||'');
  if(gzip) res.setHeader('Content-Encoding','gzip');
  res.end(gzip?file.compressed:file.bytes);
}
if(import.meta.main){
  dir=await mkdtemp('/tmp/thames-');
  live=asset(await readFile(new URL('live.js',import.meta.url)),'text/javascript');
  await git('init','--bare','--quiet');
  await sync();
  createServer(serve).listen(Number(process.env.PORT));
  setInterval(refresh,60000);
  setInterval(()=>{for(const res of clients) res.write(': ping\n\n')},15000);
}
