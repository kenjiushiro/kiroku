import type { Response } from "express";
import { randomBytes } from "node:crypto";

// Only the dedicated, signed-out page may load Google's browser library.
export function signInPage(res: Response, clientId: string, nonce: string) {
  const scriptNonce = randomBytes(24).toString("base64");
  res.set({
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "Referrer-Policy": "origin",
    "Content-Security-Policy": [
      "default-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "script-src 'nonce-" +
        scriptNonce +
        "' https://accounts.google.com/gsi/client",
      "style-src 'unsafe-inline' https://accounts.google.com/gsi/style",
      "frame-src https://accounts.google.com/gsi/",
      "connect-src 'self' https://accounts.google.com/gsi/",
      "img-src data: https://accounts.google.com",
    ].join("; "),
  });
  return res.type("html").send(`<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ingresar a Kiroku</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f8fa;color:#192b3c;font:16px/1.5 system-ui;display:grid;place-items:center;min-height:100dvh}
main{background:white;border:1px solid #dfe6ec;border-radius:20px;width:min(440px,94vw);padding:38px 14px;text-align:center}
b,a{color:#087769}b{font-size:24px;letter-spacing:-1px}h1{font-size:24px;letter-spacing:-.7px;margin:24px 0 4px}p{font-size:14px;color:#526478;margin:6px auto 22px;max-width:300px}
#button{display:flex;justify-content:center;min-height:44px}a{font-size:14px;display:inline-block;margin-top:16px}
@media(prefers-color-scheme:dark){body{background:#10171e;color:white}main{background:#1b252f;border-color:#31404e}p{color:#c3ced8}a,b{color:#67dfc9}}
</style></head>
<body><main><b>Kiroku</b><h1>Acceso privado</h1>
<p>Elegí la cuenta de Google autorizada para este dispositivo.</p>
<div id="button"></div><p id="status" role="status">Cargando Google…</p>
<a href="/">Volver a Kiroku</a></main>
<script nonce="${scriptNonce}">
const statusText=document.getElementById("status");
const button=document.getElementById("button");
let submitted=false;
async function signIn({credential}){
 if(submitted)return;
 submitted=true;button.replaceChildren();statusText.textContent="Verificando tu cuenta…";
 try{
 const result=await fetch("/auth/google/callback",{method:"POST",headers:{"X-Kiroku":"1","Content-Type":"text/plain"},body:credential,redirect:"error"});
 const data=await result.json();
 location.replace(result.ok?(data.pending?"/?login=pending":"/"):"/?login=denied");
 }catch{location.replace("/?login=denied")}
}
const sdk=document.createElement('script');
sdk.src="https://accounts.google.com/gsi/client";
sdk.onload=()=>{
 google.accounts.id.initialize({client_id:${JSON.stringify(clientId)},nonce:${JSON.stringify(nonce)},callback:signIn,auto_select:false,ux_mode:"popup"});
 google.accounts.id.renderButton(button,{theme:"outline",size:"large",text:"continue_with",locale:"es",width:256});
 statusText.textContent="";
};
sdk.onerror=()=>{statusText.textContent="No se pudo conectar con Google. Revisá la conexión y recargá la página."};
document.head.appendChild(sdk);
window.onpageshow=e=>{if(e.persisted)location.reload()};
</script></body></html>`);
}
