import type { DeckEntry, DeckGroup } from "../deck-model.js";
import { SlidesModel } from "../deck-model.js";
import { SlideTheme } from "../slide-theme.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";
import { Menu } from "./menu.js";
import type { MenuEntry } from "./menu.js";
import { Sheet } from "./sheet.js";
import type { SlidesBoard } from "./slides-board.js";
import { SlideFrame } from "./slide-frame.js";

/** Where a dragged deck would land. */
export interface DropTarget {
    group_id: string | null;
    /** Its place among the group's decks, from 0; null for the end. */
    index: number | null;
    /** Drop it into History rather than a group. */
    is_archive: boolean;
}

/**
 * The column of decks at the page's left: the decks in no group, then each
 * group, folding open and shut, then History at the bottom, shut until
 * opened, holding the archived decks. Decks are dragged between groups and
 * into History; rows keep their elements across changes, so a move slides
 * them to their new place.
 */
export class DeckList {
    static readonly DRAG_THRESHOLD = 5;

    static readonly MOVE_MS = 260;

    static readonly HISTORY_KEY = "history";

    readonly element: HTMLElement;

    private readonly board: SlidesBoard;
    private readonly scroller = Dom.element("div", "deck-scroller");
    private readonly loose = Dom.element("div", "deck-rows loose-rows");
    private readonly groups_host = Dom.element("div", "group-stack");
    private readonly history = Dom.element("section", "deck-group history-group");
    private readonly history_rows = Dom.element("div", "deck-rows");
    private readonly history_count = Dom.element("span", "group-count");
    private readonly empty = Dom.element("div", "deck-empty");
    private readonly drop_line = Dom.element("div", "drop-line");
    private readonly map_rows = new Map<string, HTMLElement>();
    private readonly map_groups = new Map<string, HTMLElement>();
    private is_history_open = false;
    private renaming_id: string | null = null;
    private drag_deck_id: string | null = null;
    private drag_ghost: HTMLElement | undefined = undefined;
    private drag_target: DropTarget | undefined = undefined;

    /**
     * @param board - the page's state
     * @param host - where the column goes
     */
    constructor(board: SlidesBoard, host: HTMLElement) {
        this.board = board;
        this.element = host;
        host.classList.add("deck-column");
        const header = Dom.element("header", "deck-header");
        const title = Dom.element("h1", "deck-heading", "Slides");
        const new_group = Dom.icon_button(Icons.FOLDER_PLUS, "New group", "icon-button");
        new_group.addEventListener("click", () => this.create_group());
        const new_deck = Dom.icon_button(Icons.PLUS, "New deck", "icon-button");
        new_deck.addEventListener("click", () => this.create_deck(null));
        header.append(title, Dom.element("span", "rr-grow"), new_group, new_deck);
        const history_header = this.group_header(Icons.HISTORY, "History", this.history_count, () => {
            this.is_history_open = !this.is_history_open;
            this.render();
        });
        history_header.classList.add("history-header");
        history_header.dataset["drop"] = DeckList.HISTORY_KEY;
        this.history.append(history_header, this.fold_body(this.history_rows));
        this.loose.dataset["drop"] = "";
        this.empty.append(Dom.icon(Icons.SLIDES, "empty-icon"), Dom.element("p", "empty-text", "No decks yet"));
        this.scroller.append(this.empty, this.loose, this.groups_host, this.history, this.drop_line);
        host.append(header, this.scroller);
    }

    /** Draw the list as the library is now. */
    render(): void {
        const library = this.board.client.library;
        const list_before = this.positions();
        const set_seen = new Set<string>();
        const list_active = library.list_entries.filter((entry: DeckEntry) => entry.archived_at === null);
        const list_archived = library.list_entries
            .filter((entry: DeckEntry) => entry.archived_at !== null)
            .sort((left: DeckEntry, right: DeckEntry) => (right.archived_at ?? "").localeCompare(left.archived_at ?? ""));
        this.place_rows(this.loose, list_active.filter((entry: DeckEntry) => entry.group_id === null), set_seen);
        const list_group_elements: HTMLElement[] = [];
        for (const group of library.list_groups) {
            const section = this.group_section(group);
            const list_entries = list_active.filter((entry: DeckEntry) => entry.group_id === group.id);
            const rows = section.querySelector<HTMLElement>(".deck-rows");
            if (rows !== null) {
                this.place_rows(rows, list_entries, set_seen);
            }
            const count = section.querySelector<HTMLElement>(".group-count");
            if (count !== null) {
                count.textContent = String(list_entries.length);
            }
            section.classList.toggle("is-open", !group.is_collapsed);
            section.querySelector(".group-header")?.setAttribute("aria-expanded", String(!group.is_collapsed));
            section.classList.toggle("is-empty", list_entries.length === 0);
            list_group_elements.push(section);
        }
        for (const [group_id, section] of this.map_groups) {
            if (!library.list_groups.some((group: DeckGroup) => group.id === group_id)) {
                section.remove();
                this.map_groups.delete(group_id);
            }
        }
        list_group_elements.forEach((section: HTMLElement, index: number) => {
            if (this.groups_host.children[index] !== section) {
                this.groups_host.insertBefore(section, this.groups_host.children[index] ?? null);
            }
        });
        this.place_rows(this.history_rows, list_archived, set_seen);
        this.history_count.textContent = String(list_archived.length);
        this.history.hidden = list_archived.length === 0;
        this.history.classList.toggle("is-open", this.is_history_open);
        this.history.querySelector(".group-header")?.setAttribute("aria-expanded", String(this.is_history_open));
        for (const [deck_id, row] of this.map_rows) {
            if (!set_seen.has(deck_id)) {
                row.remove();
                this.map_rows.delete(deck_id);
            }
        }
        this.empty.hidden = !this.board.client.is_ready || library.list_entries.length > 0;
        this.element.classList.toggle("is-collapsed", !this.board.is_list_open);
        this.animate_moves(list_before);
    }

    private place_rows(host: HTMLElement, list_entries: DeckEntry[], set_seen: Set<string>): void {
        list_entries.forEach((entry: DeckEntry, index: number) => {
            set_seen.add(entry.id);
            const row = this.row(entry);
            if (host.children[index] !== row) {
                host.insertBefore(row, host.children[index] ?? null);
            }
        });
        while (host.children.length > list_entries.length) {
            host.lastElementChild?.remove();
        }
    }

    private row(entry: DeckEntry): HTMLElement {
        let row = this.map_rows.get(entry.id);
        if (row === undefined) {
            row = this.new_row(entry.id);
            this.map_rows.set(entry.id, row);
        }
        const is_current = this.board.deck_id === entry.id;
        row.classList.toggle("is-current", is_current);
        row.classList.toggle("is-archived", entry.archived_at !== null);
        row.setAttribute("aria-current", is_current ? "true" : "false");
        const swatch = row.querySelector<HTMLElement>(".deck-swatch");
        if (swatch !== null) {
            swatch.style.background = SlideTheme.accent_color(entry.accent, SlideFrame.scheme);
        }
        const title = row.querySelector<HTMLElement>(".deck-title");
        if (title !== null && this.renaming_id !== entry.id) {
            title.textContent = entry.title;
        }
        const count = row.querySelector<HTMLElement>(".deck-count");
        if (count !== null) {
            count.textContent = String(entry.slide_count);
        }
        row.title = entry.title;
        return row;
    }

    private new_row(deck_id: string): HTMLElement {
        const row = Dom.element("div", "deck-row");
        row.dataset["deckId"] = deck_id;
        row.setAttribute("role", "button");
        row.tabIndex = 0;
        const more = Dom.icon_button(Icons.MORE, "More", "icon-button small row-more");
        more.addEventListener("click", (event: MouseEvent) => {
            event.stopPropagation();
            Menu.open({ element: more }, this.row_menu(deck_id));
        });
        more.addEventListener("pointerdown", (event: PointerEvent) => event.stopPropagation());
        row.append(Dom.element("span", "deck-swatch"), Dom.element("span", "deck-title"), Dom.element("span", "deck-count"), more);
        row.addEventListener("click", () => {
            if (this.renaming_id !== deck_id) {
                this.board.open(deck_id, null).catch((err: unknown) => console.error(err));
            }
        });
        row.addEventListener("dblclick", () => this.rename_deck(deck_id));
        row.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key === "Enter" && this.renaming_id !== deck_id) {
                this.board.open(deck_id, null).catch((err: unknown) => console.error(err));
            }
        });
        row.addEventListener("contextmenu", (event: MouseEvent) => {
            event.preventDefault();
            Menu.open({ x: event.clientX, y: event.clientY }, this.row_menu(deck_id));
        });
        row.addEventListener("pointerdown", (event: PointerEvent) => this.press(event, deck_id, row));
        return row;
    }

    private group_section(group: DeckGroup): HTMLElement {
        let section = this.map_groups.get(group.id);
        if (section === undefined) {
            section = Dom.element("section", "deck-group");
            section.dataset["groupId"] = group.id;
            const count = Dom.element("span", "group-count");
            const header = this.group_header(Icons.FOLDER, group.name, count, () => {
                const current = this.board.client.library.list_groups.find((candidate: DeckGroup) => candidate.id === group.id);
                if (current !== undefined) {
                    this.board.client.send({ kind: "library", op: { kind: "collapse_group", group_id: group.id, is_collapsed: !current.is_collapsed } });
                }
            });
            header.dataset["drop"] = group.id;
            const more = Dom.icon_button(Icons.MORE, "More", "icon-button small row-more");
            more.addEventListener("click", (event: MouseEvent) => {
                event.stopPropagation();
                Menu.open({ element: more }, this.group_menu(group.id));
            });
            header.append(more);
            header.addEventListener("contextmenu", (event: MouseEvent) => {
                event.preventDefault();
                Menu.open({ x: event.clientX, y: event.clientY }, this.group_menu(group.id));
            });
            header.addEventListener("dblclick", (event: MouseEvent) => {
                event.preventDefault();
                this.rename_group(group.id);
            });
            const rows = Dom.element("div", "deck-rows");
            rows.dataset["drop"] = group.id;
            section.append(header, this.fold_body(rows));
            this.map_groups.set(group.id, section);
        }
        const name = section.querySelector<HTMLElement>(".group-name");
        if (name !== null && this.renaming_id !== group.id) {
            name.textContent = group.name;
        }
        return section;
    }

    private group_header(icon: string, name: string, count: HTMLElement, on_toggle: () => void): HTMLElement {
        const header = Dom.element("div", "group-header");
        header.setAttribute("role", "button");
        header.tabIndex = 0;
        header.append(Dom.icon(Icons.CHEVRON_RIGHT, "fold-icon"), Dom.icon(icon, "group-icon"), Dom.element("span", "group-name", name), count);
        header.addEventListener("click", on_toggle);
        header.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                on_toggle();
            }
        });
        return header;
    }

    private fold_body(rows: HTMLElement): HTMLElement {
        const body = Dom.element("div", "group-body");
        const inner = Dom.element("div", "group-inner");
        inner.append(rows);
        body.append(inner);
        return body;
    }

    private row_menu(deck_id: string): MenuEntry[] {
        const library = this.board.client.library;
        const entry = library.list_entries.find((candidate: DeckEntry) => candidate.id === deck_id);
        if (entry === undefined) {
            return [];
        }
        if (entry.archived_at !== null) {
            return [
                { kind: "item", label: "Restore", icon: Icons.RESTORE, action: () => this.board.client.send({ kind: "library", op: { kind: "restore_deck", deck_id } }) },
                { kind: "separator" },
                { kind: "item", label: "Delete for good", icon: Icons.TRASH, is_destructive: true, action: () => this.delete_deck(entry) },
            ];
        }
        const list_moves: MenuEntry[] = library.list_groups.map((group: DeckGroup): MenuEntry => ({
            kind: "item",
            label: `Move to ${group.name}`,
            icon: Icons.FOLDER,
            is_checked: entry.group_id === group.id,
            action: () => this.board.client.send({ kind: "library", op: { kind: "move_deck", deck_id, group_id: group.id, index: null } }),
        }));
        if (entry.group_id !== null) {
            list_moves.push({
                kind: "item",
                label: "Take out of group",
                action: () => this.board.client.send({ kind: "library", op: { kind: "move_deck", deck_id, group_id: null, index: null } }),
            });
        }
        return [
            { kind: "item", label: "Rename", icon: Icons.PENCIL, action: () => this.rename_deck(deck_id) },
            {
                kind: "item",
                label: "Duplicate",
                icon: Icons.COPY,
                action: () => {
                    const new_deck_id = SlidesModel.new_id("d");
                    this.board.client.send({ kind: "duplicate_deck", deck_id, new_deck_id });
                    this.board.open_when_made(new_deck_id);
                },
            },
            ...(list_moves.length === 0 ? [] : [{ kind: "separator" } as const, ...list_moves]),
            { kind: "separator" },
            { kind: "item", label: "Archive", icon: Icons.ARCHIVE, action: () => this.board.client.send({ kind: "library", op: { kind: "archive_deck", deck_id } }) },
        ];
    }

    private group_menu(group_id: string): MenuEntry[] {
        return [
            { kind: "item", label: "New deck here", icon: Icons.PLUS, action: () => this.create_deck(group_id) },
            { kind: "item", label: "Rename", icon: Icons.PENCIL, action: () => this.rename_group(group_id) },
            { kind: "separator" },
            { kind: "item", label: "Delete group", icon: Icons.TRASH, is_destructive: true, action: () => this.board.client.send({ kind: "library", op: { kind: "delete_group", group_id } }) },
        ];
    }

    private create_deck(group_id: string | null): void {
        const now = new Date();
        const deck = SlidesModel.empty_deck("Untitled deck", now);
        const slide = SlidesModel.blank_slide("title");
        slide.title = "Untitled deck";
        deck.list_slides = [slide];
        this.board.client.send({ kind: "create_deck", deck, group_id });
        this.board.open_when_made(deck.id);
    }

    private create_group(): void {
        const group: DeckGroup = { id: SlidesModel.new_id("g"), name: "New group", is_collapsed: false, created_at: new Date().toISOString() };
        this.board.client.send({ kind: "library", op: { kind: "create_group", group } });
        requestAnimationFrame(() => this.rename_group(group.id));
    }

    private async delete_deck(entry: DeckEntry): Promise<void> {
        const is_confirmed = await Sheet.confirm({
            title: `Delete “${entry.title}”?`,
            message: `Its ${entry.slide_count === 1 ? "slide" : `${entry.slide_count} slides`} and pictures are deleted for good.`,
            confirm_label: "Delete",
            is_destructive: true,
        });
        if (is_confirmed) {
            this.board.client.send({ kind: "delete_deck", deck_id: entry.id });
        }
    }

    private rename_deck(deck_id: string): void {
        const row = this.map_rows.get(deck_id);
        const title = row?.querySelector<HTMLElement>(".deck-title");
        const entry = this.board.client.library.list_entries.find((candidate: DeckEntry) => candidate.id === deck_id);
        if (title === null || title === undefined || entry === undefined) {
            return;
        }
        this.inline_edit(deck_id, title, entry.title, (text: string) => {
            if (text !== entry.title) {
                this.board.client.send({ kind: "deck", deck_id, op: { kind: "rename_deck", title: text } });
            }
        });
    }

    private rename_group(group_id: string): void {
        const section = this.map_groups.get(group_id);
        const name = section?.querySelector<HTMLElement>(".group-name");
        const group = this.board.client.library.list_groups.find((candidate: DeckGroup) => candidate.id === group_id);
        if (name === null || name === undefined || group === undefined) {
            return;
        }
        this.inline_edit(group_id, name, group.name, (text: string) => {
            if (text !== group.name) {
                this.board.client.send({ kind: "library", op: { kind: "rename_group", group_id, name: text } });
            }
        });
    }

    private inline_edit(id: string, label: HTMLElement, value: string, on_commit: (text: string) => void): void {
        this.renaming_id = id;
        const input = Dom.element("input", "inline-input");
        input.value = value;
        input.maxLength = SlidesModel.TITLE_MAX;
        input.setAttribute("aria-label", "Name");
        label.replaceChildren(input);
        input.focus();
        input.select();
        let is_done = false;
        const finish = (is_kept: boolean): void => {
            if (is_done) {
                return;
            }
            is_done = true;
            this.renaming_id = null;
            const text = input.value.trim();
            label.textContent = value;
            if (is_kept && text !== "") {
                on_commit(text);
            }
            this.render();
        };
        input.addEventListener("keydown", (event: KeyboardEvent) => {
            event.stopPropagation();
            if (event.key === "Enter") {
                event.preventDefault();
                finish(true);
            } else if (event.key === "Escape") {
                event.preventDefault();
                finish(false);
            }
        });
        input.addEventListener("blur", () => finish(true));
        input.addEventListener("click", (event: MouseEvent) => event.stopPropagation());
        input.addEventListener("pointerdown", (event: PointerEvent) => event.stopPropagation());
    }

    private press(event: PointerEvent, deck_id: string, row: HTMLElement): void {
        if (event.button !== 0 || this.renaming_id !== null) {
            return;
        }
        const start_x = event.clientX;
        const start_y = event.clientY;
        const on_move = (move: PointerEvent): void => {
            if (this.drag_deck_id === null) {
                if (Math.hypot(move.clientX - start_x, move.clientY - start_y) < DeckList.DRAG_THRESHOLD) {
                    return;
                }
                this.begin_drag(deck_id, row, move);
            }
            this.move_drag(move);
        };
        const on_up = (): void => {
            document.removeEventListener("pointermove", on_move);
            document.removeEventListener("pointerup", on_up);
            document.removeEventListener("pointercancel", on_up);
            if (this.drag_deck_id !== null) {
                this.end_drag();
                row.addEventListener("click", (click: MouseEvent) => click.stopImmediatePropagation(), { capture: true, once: true });
            }
        };
        document.addEventListener("pointermove", on_move);
        document.addEventListener("pointerup", on_up);
        document.addEventListener("pointercancel", on_up);
    }

    private begin_drag(deck_id: string, row: HTMLElement, event: PointerEvent): void {
        const rect = row.getBoundingClientRect();
        const ghost = row.cloneNode(true);
        if (!(ghost instanceof HTMLElement)) {
            return;
        }
        ghost.classList.add("drag-ghost");
        ghost.style.width = `${rect.width}px`;
        ghost.style.left = `${event.clientX - (event.clientX - rect.left)}px`;
        ghost.style.top = `${rect.top}px`;
        ghost.dataset["offsetX"] = String(event.clientX - rect.left);
        ghost.dataset["offsetY"] = String(event.clientY - rect.top);
        document.body.append(ghost);
        requestAnimationFrame(() => ghost.classList.add("is-lifted"));
        row.classList.add("is-dragging");
        this.element.classList.add("is-dragging");
        this.drag_deck_id = deck_id;
        this.drag_ghost = ghost;
        this.drag_target = undefined;
    }

    private move_drag(event: PointerEvent): void {
        const ghost = this.drag_ghost;
        if (this.drag_deck_id === null || ghost === undefined) {
            return;
        }
        ghost.style.left = `${event.clientX - Number(ghost.dataset["offsetX"] ?? 0)}px`;
        ghost.style.top = `${event.clientY - Number(ghost.dataset["offsetY"] ?? 0)}px`;
        this.drag_target = this.target_at(event.clientX, event.clientY, this.drag_deck_id);
        this.show_target(this.drag_target, event.clientY);
    }

    private end_drag(): void {
        const deck_id = this.drag_deck_id;
        const ghost = this.drag_ghost;
        const target = this.drag_target;
        this.drag_deck_id = null;
        this.drag_ghost = undefined;
        this.drag_target = undefined;
        if (deck_id === null || ghost === undefined) {
            return;
        }
        this.drop_line.classList.remove("is-shown");
        this.element.classList.remove("is-dragging");
        this.scroller.querySelectorAll(".is-drop-target").forEach((element: Element) => element.classList.remove("is-drop-target"));
        this.map_rows.get(deck_id)?.classList.remove("is-dragging");
        const row = this.map_rows.get(deck_id);
        if (target !== undefined) {
            if (target.is_archive) {
                this.board.client.send({ kind: "library", op: { kind: "archive_deck", deck_id } });
            } else {
                const entry = this.board.client.library.list_entries.find((candidate: DeckEntry) => candidate.id === deck_id);
                if (entry !== undefined && entry.archived_at !== null) {
                    this.board.client.send({ kind: "library", op: { kind: "restore_deck", deck_id } });
                }
                this.board.client.send({ kind: "library", op: { kind: "move_deck", deck_id, group_id: target.group_id, index: target.index } });
                if (target.group_id !== null) {
                    const group = this.board.client.library.list_groups.find((candidate: DeckGroup) => candidate.id === target.group_id);
                    if (group?.is_collapsed === true) {
                        this.board.client.send({ kind: "library", op: { kind: "collapse_group", group_id: group.id, is_collapsed: false } });
                    }
                }
            }
        }
        const settle = row?.getBoundingClientRect();
        if (settle !== undefined && settle.height > 0 && target?.is_archive !== true) {
            ghost.style.left = `${settle.left}px`;
            ghost.style.top = `${settle.top}px`;
        }
        ghost.classList.remove("is-lifted");
        ghost.classList.add("is-dropping");
        setTimeout(() => ghost.remove(), Dom.is_reduced_motion() ? 0 : DeckList.MOVE_MS);
    }

    private target_at(x: number, y: number, deck_id: string): DropTarget | undefined {
        const hit = document.elementFromPoint(x, y);
        if (!(hit instanceof Element) || !this.scroller.contains(hit)) {
            return undefined;
        }
        const row = hit.closest<HTMLElement>(".deck-row");
        if (row !== null && row.dataset["deckId"] !== deck_id && !row.classList.contains("is-archived")) {
            const host = row.parentElement;
            const group_id = host?.dataset["drop"] ?? "";
            const list_siblings = [...(host?.children ?? [])].filter((child: Element) => child instanceof HTMLElement && child.dataset["deckId"] !== deck_id);
            const rect = row.getBoundingClientRect();
            const position = list_siblings.indexOf(row) + (y > rect.top + rect.height / 2 ? 1 : 0);
            return { group_id: group_id === "" ? null : group_id, index: position, is_archive: false };
        }
        const zone = hit.closest<HTMLElement>("[data-drop]");
        if (zone === null) {
            return undefined;
        }
        const key = zone.dataset["drop"] ?? "";
        if (key === DeckList.HISTORY_KEY) {
            return { group_id: null, index: null, is_archive: true };
        }
        return { group_id: key === "" ? null : key, index: null, is_archive: false };
    }

    private show_target(target: DropTarget | undefined, y: number): void {
        this.scroller.querySelectorAll(".is-drop-target").forEach((element: Element) => element.classList.remove("is-drop-target"));
        this.drop_line.classList.remove("is-shown");
        if (target === undefined) {
            return;
        }
        if (target.is_archive) {
            this.history.classList.add("is-drop-target");
            return;
        }
        const host = target.group_id === null ? this.loose : this.map_groups.get(target.group_id)?.querySelector<HTMLElement>(".deck-rows");
        if (host === null || host === undefined) {
            return;
        }
        const section = target.group_id === null ? undefined : this.map_groups.get(target.group_id);
        if (target.index === null || section?.classList.contains("is-open") === false) {
            (section ?? this.loose).classList.add("is-drop-target");
            return;
        }
        const list_rows = [...host.children].filter((child: Element) => child instanceof HTMLElement && !child.classList.contains("is-dragging"));
        const before = list_rows[target.index];
        const after = list_rows[target.index - 1];
        const scroller_rect = this.scroller.getBoundingClientRect();
        const anchor = before?.getBoundingClientRect().top ?? after?.getBoundingClientRect().bottom ?? y;
        this.drop_line.style.transform = `translateY(${anchor - scroller_rect.top + this.scroller.scrollTop - 1}px)`;
        this.drop_line.classList.add("is-shown");
    }

    private positions(): Map<HTMLElement, number> {
        const map_positions = new Map<HTMLElement, number>();
        for (const element of [...this.map_rows.values(), ...this.map_groups.values(), this.history]) {
            if (element.isConnected) {
                map_positions.set(element, element.getBoundingClientRect().top);
            }
        }
        return map_positions;
    }

    private animate_moves(map_before: Map<HTMLElement, number>): void {
        if (Dom.is_reduced_motion()) {
            return;
        }
        for (const [element, top] of map_before) {
            if (!element.isConnected || element.classList.contains("is-dragging")) {
                continue;
            }
            const delta = top - element.getBoundingClientRect().top;
            if (Math.abs(delta) < 1) {
                continue;
            }
            element.animate(
                [{ transform: `translateY(${delta}px)` }, { transform: "none" }],
                { duration: DeckList.MOVE_MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
            );
        }
    }
}
