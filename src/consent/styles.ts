/** Colors of both themes. Every text/background pair is checked against WCAG AA in the tests. */
export const PALETTE = {
  light: {
    bg: "#ffffff",
    fg: "#14171c",
    muted: "#495260",
    border: "#c9ced6",
    off: "#6b7280",
    accent: "#1d4ed8",
  },
  dark: {
    bg: "#171a20",
    fg: "#f1f3f6",
    muted: "#b7beca",
    border: "#3a404b",
    off: "#8b93a1",
    accent: "#8ab4ff",
  },
} as const;

export const STYLES = `
:host{all:initial}
*{box-sizing:border-box}
[hidden]{display:none!important}
.root{--radius:14px;position:fixed;inset:0;pointer-events:none;z-index:2147483000;font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;color:var(--fg);-webkit-text-size-adjust:100%;overflow-wrap:anywhere;color-scheme:light}
.root[data-theme=dark]{color-scheme:dark}
button,input{font:inherit;color:inherit}
.banner,.overlay{pointer-events:auto}
@supports (color:color-mix(in srgb,red 50%,blue)){::selection{background:color-mix(in srgb,var(--accent) 24%,transparent)}}
.banner,.dialog{position:absolute;background:var(--bg);color:var(--fg);max-height:92vh;max-height:calc(100dvh - 32px);overflow:auto;overscroll-behavior:contain;outline:none}
.root[data-cart-open] .banner{visibility:hidden}
.banner.enter,.dialog.enter{animation:in .22s ease-out}
.banner.closing{animation:out .2s ease-in forwards;pointer-events:none}
.bottom{left:0;right:0;bottom:0;border-top:1px solid var(--border);box-shadow:0 -8px 28px rgba(15,23,42,.12);padding:16px 24px calc(16px + env(safe-area-inset-bottom,0px))}
.bottom .inner{display:grid;grid-template-columns:minmax(0,1fr) 480px;grid-template-areas:"head head" "text actions" "foot actions";gap:6px 32px;align-items:center;max-width:1120px;margin:auto}
.card,.dialog{border:1px solid var(--border);border-radius:var(--radius);padding:20px;box-shadow:0 12px 40px rgba(15,23,42,.22)}
.card{bottom:16px;width:min(400px,calc(100% - 32px))}
.bottom-left{left:16px}
.bottom-right{right:16px}
.center{inset:0;margin:auto;height:max-content;width:min(474px,calc(100% - 24px));padding:20px 24px 16px}
.card .inner{display:flex;flex-direction:column;gap:12px}
.head{grid-area:head;display:flex;align-items:center;gap:8px;min-height:28px}
.head img{max-width:35%;width:auto;height:auto;max-height:32px;object-fit:contain}
.brand{font-size:18px;font-weight:650;letter-spacing:-.02em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.x{margin:-8px -10px -8px auto;width:44px;height:44px;border:0;border-radius:var(--radius);background:none;cursor:pointer;display:grid;place-items:center;flex:none}
.x:hover{background:color-mix(in srgb,var(--fg) 10%,transparent)}
.text{grid-area:text}
.title{font-size:22px;font-weight:650;line-height:1.28;letter-spacing:-.02em;text-wrap:balance;margin:0 0 8px}
.bottom .title{font-size:18px}
.desc,.cat p{margin:0;color:var(--muted);text-wrap:pretty}
.actions{grid-area:actions;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,max(8.5em,calc(50% - 4px))),1fr));gap:8px}
.actions>:last-child{grid-column:1/-1}
.btn,.link-btn{display:block;min-width:0;min-height:44px;padding:8px 10px;border:1px solid var(--accent);border-radius:var(--radius);font-size:13px;font-weight:600;cursor:pointer;overflow-wrap:anywhere}
.btn{background:var(--accent);color:var(--on-accent)}
.alt,.dialog .btn:not(:last-child){border-color:var(--off);background:transparent;color:var(--fg)}
.link-btn{border-color:transparent;background:transparent;color:var(--fg);text-decoration:underline;text-underline-offset:3px}
.btn:hover{box-shadow:inset 0 0 0 1px currentColor}
.link-btn:hover{text-decoration-thickness:2px}
button:focus-visible,a:focus-visible,summary:focus-visible,input:focus-visible+.track{outline:2px solid var(--focus);outline-offset:2px}
.foot{grid-area:foot;display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12px;color:var(--muted)}
.foot a{color:inherit;text-underline-offset:3px;display:inline-flex;align-items:center;gap:5px;min-height:28px}
.foot .powered{margin-left:auto;text-decoration:none;font-size:11px}
.foot a:hover,.foot a:focus-visible{text-decoration:underline;color:var(--fg)}
.foot b{font-weight:700}
.foot svg{display:block;flex:none}
.overlay{position:absolute;inset:0;background:rgba(10,12,16,.48);display:flex;align-items:center;justify-content:center;padding:12px}
.overlay.enter{animation:fade .2s ease-out}
.overlay.closing{animation:fadeout .2s ease-in forwards;pointer-events:none}
.dialog{position:relative;width:min(516px,100%);display:flex;flex-direction:column;padding:20px 24px 16px;box-shadow:0 16px 48px rgba(0,0,0,.3)}
.dialog .title{margin:12px 0}
.d-body{overflow:auto;overscroll-behavior:contain;margin:0 -6px;padding:0 6px}
.cat{border-top:1px solid var(--border);padding:10px 0}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:26px}
label.row{cursor:pointer;position:relative}
.cat-title{font-weight:650;font-size:15px}
.always{font-size:12px;color:var(--muted);font-weight:550}
.cat p{margin:2px 0;font-size:13px}
.cat .svc,summary{font-size:12px;font-weight:600;color:var(--link)}
summary{cursor:pointer;width:fit-content;padding:5px 0;list-style:none}
summary::-webkit-details-marker{display:none}
summary:after{content:"";display:inline-block;height:6px;width:6px;margin:0 2px 3px 8px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)}
details[open] summary:after{transform:translateY(3px) rotate(225deg)}
summary:hover{text-decoration:underline;text-underline-offset:3px}
.switch{display:flex;align-items:center;flex:none}
.switch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.track{width:40px;height:24px;border:1px solid var(--off);border-radius:12px;display:block;padding:2px;pointer-events:none}
.track::after{content:"";display:block;width:18px;height:18px;border-radius:50%;background:var(--off);transition:transform .15s}
input:checked+.track{background:var(--accent);border-color:var(--accent)}
input:checked+.track::after{transform:translateX(16px);background:var(--on-accent)}
.d-foot{display:flex;flex-direction:column;gap:10px;padding-top:6px}
@keyframes in{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes fade{from{opacity:0}to{opacity:1}}
@keyframes out{from{opacity:1;transform:none}to{opacity:0;transform:translateY(12px)}}
@keyframes fadeout{from{opacity:1}to{opacity:0}}
@media(min-width:641px){
.bottom .actions{grid-template-columns:repeat(auto-fit,minmax(min(100%,8.5em),1fr))}
.bottom .actions>:last-child{grid-column:auto}
}
@media(max-width:960px){
.bottom .inner{grid-template-columns:minmax(0,1fr);grid-template-areas:"head" "text" "actions" "foot";gap:12px}
}
@media(max-width:640px){
.bottom{padding:16px 16px calc(16px + env(safe-area-inset-bottom,0px))}
.card,.dialog{padding:16px}
.card:not(.center){left:8px;right:8px;bottom:8px;width:auto}
.title{font-size:21px}
.foot{font-size:11px}
.btn,.link-btn{padding:8px 5px}
.dialog .btn{font-size:12px}
}
@media(max-height:460px){
.dialog{display:block}
.d-body{overflow:visible}
}
@media(forced-colors:active){
.switch input{position:static;opacity:1;width:24px;height:24px}
.track{display:none}
}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`.replace(/\n/g, "");
