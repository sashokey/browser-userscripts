export const interest = "Not interested";
export const channel = "Don't recommend channel";
export const interestIcon = "M3 3L12 12";
export const channelIcon = "M3 9H15";
type Row = {
  key: string;
  label: string;
  icon?: string;
  modelIcon?: string;
  modelCommand?: object;
  attributes?: string;
  rowAttributes?: string;
};
export type Menu = {
  rows?: Row[];
  delayed?: boolean;
  linkToCard?: boolean;
  unrelatedPopup?: boolean;
  conflictingRow?: boolean;
  noNativeClose?: boolean;
  nativeNoop?: boolean;
  deferredClose?: boolean;
};

export function card(
  id: string,
  video: string,
  tag = "yt-lockup-view-model",
): string {
  const lockup = tag === "yt-lockup-view-model";
  const trigger =
    '<button type="button" class="fixture-trigger" aria-label="Action menu">More</button>';
  const menu = lockup
    ? `<div class="ytLockupMetadataViewModelMenuButton">${trigger}</div>`
    : `<ytd-menu-renderer>${trigger}</ytd-menu-renderer>`;
  const thumbnail = lockup
    ? 'class="ytLockupViewModelContentImage"'
    : 'id="thumbnail"';
  return `<${tag} id="${id}" data-video-card><a ${thumbnail} href="/watch?v=${video}"><img alt="${id}"></a>${menu}</${tag}>`;
}

export function installNativeMenu({
  rows,
  delayed,
  linkToCard,
  unrelatedPopup,
  conflictingRow,
  noNativeClose,
  nativeNoop,
  deferredClose,
}: Required<Menu>): void {
  const mobile = location.hostname === "m.youtube.com";
  const openers = new WeakMap<Element, () => void>();
  for (const card of document.querySelectorAll<HTMLElement>(
    "[data-video-card]",
  )) {
    const trigger = card.querySelector("button.fixture-trigger");
    const original = [card.querySelector("a"), trigger?.parentElement];
    const rowData = (id: string, key: string, command?: object) => ({
      rendererContext: {
        commandContext: {
          onTap: {
            innertubeCommand: command ?? {
              feedbackEndpoint: { feedbackToken: `${id}:${key}` },
            },
          },
        },
      },
    });
    const itemData = rows.map(({ key, label, modelIcon, modelCommand }) => ({
      ...rowData(card.id, key, modelCommand),
      ...(modelIcon !== undefined &&
        modelIcon !== "" && {
          title: { content: label },
          leadingImage: {
            sources: [{ clientResource: { imageName: modelIcon } }],
          },
        }),
    }));
    if (
      linkToCard &&
      trigger !== null &&
      (mobile || rows.some((row) => (row.modelIcon?.length ?? 0) > 0))
    ) {
      const view = document.createElement("button-view-model");
      const listViewModel = {
        listItems: itemData.map((listItemViewModel) => ({ listItemViewModel })),
      };
      const inlineContent = { sheetViewModel: { content: { listViewModel } } };
      const innertubeCommand = {
        showSheetCommand: { panelLoadingStrategy: { inlineContent } },
      };
      Object.assign(view, { data: { onTap: { innertubeCommand } } });
      trigger.before(view);
      view.append(trigger);
    }
    trigger?.addEventListener("click", () => {
      const originalVideo = card.querySelector("a")?.getAttribute("href") ?? "";
      card.dataset["menuOpens"] = String(
        Number(card.dataset["menuOpens"] ?? "0") + 1,
      );
      const open = (): void => {
        const menu = document.createElement("yt-sheet-view-model");
        const sheet = mobile && deferredClose;
        const dropdown = document.createElement(
          sheet ? "bottom-sheet-container" : "tp-yt-iron-dropdown",
        );
        if (sheet) {
          dropdown.setAttribute("role", "dialog");
          dropdown.append(document.createElement("ytw-scrim"));
        }
        menu.setAttribute("role", "menu");
        menu.dataset["owner"] = card.id;
        if (linkToCard && !mobile)
          Object.assign(menu, { positionTarget: trigger });
        const close = (): void => {
          (noNativeClose ? menu : dropdown).remove();
          document.body.removeEventListener("click", dismiss);
        };
        const dismiss = (event: MouseEvent): void => {
          if (event.target === document.body) close();
        };
        for (const [
          index,
          { key, label, icon, attributes = "", rowAttributes = "" },
        ] of rows.entries()) {
          menu.insertAdjacentHTML(
            "beforeend",
            `<yt-list-item-view-model ${rowAttributes}><button type="button" role="menuitem" ${attributes}>${icon !== undefined && icon !== "" ? `<svg width="24" height="24" aria-hidden="true"><path d="${icon}"></path></svg>` : ""}</button></yt-list-item-view-model>`,
          );
          const wrong = conflictingRow && key === "channel";
          if (
            linkToCard &&
            ((mobile && key === "channel") ||
              (rows[index]?.modelIcon?.length ?? 0) > 0)
          )
            Object.assign(menu.lastElementChild ?? {}, {
              data: wrong ? rowData("beta", key) : itemData[index],
            });
          const data = itemData[index];
          const targetId: unknown =
            data === undefined ? undefined : Reflect.get(data, "targetId");
          if (!wrong && typeof targetId === "string")
            menu.lastElementChild?.setAttribute("data-target-id", targetId);
          const button = menu.lastElementChild?.querySelector("button");
          if (button == null) throw new Error("Missing native menu button");
          button.append(label);
          button.addEventListener("click", () => {
            card.dataset["nativeClicks"] = String(
              Number(card.dataset["nativeClicks"] ?? "0") + 1,
            );
            if (nativeNoop) {
              close();
              return;
            }
            if (wrong) {
              document
                .querySelector("#beta")
                ?.setAttribute("data-selection", key);
              close();
              return;
            }
            card.dataset["selection"] = `${key}:${originalVideo}`;
            if (key === "save") {
              close();
              return;
            }
            const undo = document.createElement("button");
            undo.type = "button";
            undo.textContent = "Undo";
            undo.addEventListener("click", () => {
              card.replaceChildren(
                ...original.filter(
                  (node) => node !== null && node !== undefined,
                ),
              );
            });
            card.replaceChildren(undo);
            if (deferredClose)
              card.addEventListener("fixture-complete-native-close", close, {
                once: true,
              });
            else close();
          });
        }
        if (noNativeClose) document.body.append(menu);
        else {
          Object.assign(dropdown, { close });
          dropdown.append(menu);
          document.body.append(dropdown);
        }
        document.body.addEventListener("click", dismiss);
      };
      if (delayed) openers.set(card, open);
      else open();
      if (unrelatedPopup) {
        const unrelated = document.createElement("yt-sheet-view-model");
        unrelated.setAttribute("role", "menu");
        unrelated.dataset["owner"] = "unrelated";
        unrelated.innerHTML =
          '<yt-list-item-view-model><button role="menuitem">Not interested</button></yt-list-item-view-model>';
        unrelated.querySelector("button")?.addEventListener("click", () => {
          unrelated.dataset["selected"] = "yes";
        });
        document.body.append(unrelated);
      }
    });
  }
  document.addEventListener("fixture-open-native-menu", (event) => {
    if (!(event.target instanceof Element)) return;
    const open = openers.get(event.target);
    openers.delete(event.target);
    open?.();
  });
}

type InlineAction = {
  label: string;
  icon: string;
  key?: string;
  command?: object;
};
export const inlineInterest = {
  label: interest,
  icon: "HIDE",
  key: "interest",
};
export const inlineChannel = { label: channel, icon: "REMOVE", key: "channel" };

export function setInlineMenu(
  element: Element,
  {
    actions,
    keepTrigger = false,
    download = false,
  }: {
    actions: InlineAction[];
    keepTrigger?: boolean;
    download?: boolean;
  },
): void {
  const button = element.querySelector("button.fixture-trigger");
  if (button === null) throw new Error("Missing menu trigger");
  const current = button.closest("button-view-model");
  const view = element.ownerDocument.createElement("button-view-model");
  const listItems: object[] = actions.map(({ label, icon, key, command }) => ({
    listItemViewModel: {
      title: { content: label },
      leadingImage: { sources: [{ clientResource: { imageName: icon } }] },
      rendererContext: {
        commandContext: {
          onTap: {
            innertubeCommand:
              command ??
              (key !== undefined && key !== ""
                ? {
                    feedbackEndpoint: { feedbackToken: `${element.id}:${key}` },
                  }
                : {}),
          },
        },
      },
    },
  }));
  if (download) listItems.push({ downloadListItemViewModel: {} });
  const inlineContent = {
    sheetViewModel: { content: { listViewModel: { listItems } } },
  };
  const innertubeCommand = {
    showSheetCommand: { panelLoadingStrategy: { inlineContent } },
  };
  const data = { onTap: { innertubeCommand } };
  if (keepTrigger && current !== null) {
    Object.assign(current, { data });
    return;
  }
  Object.assign(view, { data });
  (current ?? button).replaceWith(view);
  view.append(button);
}
