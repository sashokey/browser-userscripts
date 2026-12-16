import { ID } from './selectors.ts';
export function installStyle() {
  const style = document.createElement('style');
  style.id = ID + '-style';
  style.textContent = `
    [data-ozr-hidden]{display:none!important}
    [data-ozr-flow="viewport"]{overflow:visible!important}
    [data-ozr-flow="gap"]{height:0!important}
    [data-ozr-flow="lead"],[data-ozr-flow="join"]{margin-top:var(--ozr-lift)!important}
    [data-ozr-flow="lead"]{grid-column-end:var(--ozr-end)!important}
    [data-ozr] [data-ozr-range]{margin-bottom:0}
    [data-ozr] [data-ozr-field] p{display:block;pointer-events:none}
    [data-ozr] [data-ozr-field][data-ozr-focus]{outline:1px solid var(--bgActionPrimary,#005bff)}
    [data-ozr] [data-ozr-field][data-ozr-value] p{visibility:hidden}
    [data-ozr] [data-ozr-field]:has(input[aria-invalid="true"]){border-color:var(--ozAccentAlert,#f91155)}
    [data-ozr] [data-ozr-error]{color:var(--ozAccentAlert,#f91155);font-size:12px;line-height:16px;margin-top:8px}
    [data-ozr] [data-ozr-error]:empty{display:none}
    [data-ozr-empty]{box-sizing:border-box;padding:32px 24px;color:var(--textSecondary,#707f8d);font:inherit}
    [data-ozr-empty][hidden]{display:none}
    [data-ozr-delivery]{display:block;box-sizing:border-box;flex:0 0 100%;width:100%;min-width:0;margin:0 0 24px;color:var(--ozTextPrimary,#001a34);font:inherit}
    [data-ozr-delivery] label{display:flex;box-sizing:border-box;align-items:center;justify-content:space-between;gap:16px;width:100%;margin:0;padding:0;position:relative;cursor:pointer;min-height:32px;color:inherit;font-family:inherit;font-size:16px;line-height:20px;font-weight:600}
    [data-ozr-delivery] input{position:absolute;right:0;top:50%;transform:translateY(-50%);width:44px;height:28px;margin:0;opacity:0;cursor:pointer}
    [data-ozr-switch]{display:block;box-sizing:content-box;flex:0 0 44px;width:44px;height:28px;margin:2px 0;border-radius:16px;background:var(--graphicNeutral,#dfe5ef);pointer-events:none}
    [data-ozr-switch]::after{content:"";display:block;width:24px;height:24px;margin:2px;border-radius:50%;background:#fff}
    [data-ozr-delivery] input:checked + [data-ozr-switch]{background:var(--bgActionPrimary,#005bff)}
    [data-ozr-delivery] input:checked + [data-ozr-switch]::after{transform:translateX(16px)}
    [data-ozr-delivery] input:focus-visible + [data-ozr-switch]{outline:2px solid var(--bgActionPrimary,#005bff);outline-offset:3px}
  `;
  document.head.append(style);
}
