import { mobile } from "./dom.ts";

const mixThumbnail = String.raw`a:is([href*="?list=RD"],[href*="\26 list=RD"]) yt-collection-thumbnail-view-model`;

export function hideMixes(): void {
  const radioCard = mobile ? "ytm-radio-renderer" : "ytd-radio-renderer";
  const mixCard = `yt-lockup-view-model:has(${mixThumbnail})`;
  const richCard = mobile ? "ytm-rich-item-renderer" : "ytd-rich-item-renderer";
  const cardSlot = mobile ? ">" : "> #content >";

  GM_addStyle(
    `${radioCard},${mixCard},${richCard}:has(${cardSlot} yt-lockup-view-model ${mixThumbnail},${cardSlot} ${radioCard}){display:none!important}`,
  );
}
