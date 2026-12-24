/**
 * Browser half of @owenzhao_is_here/dsh-minimax-usage.
 *
 * One seat, one job: a quiet chip beside the model name that says how the
 * MiniMax coding plan is doing, and a card that opens on click with the
 * numbers behind it — the same shape MiniMax Code shows:
 *
 *   5 小时限额        已用 30%
 *   2小时6分后重置    总额 100%
 *   周限额            无限制
 *
 * The chip answers two different questions depending on where the work runs.
 * On a MiniMax route the plan is what is being spent, so the chip shows the
 * share of the window already used. On any other route the plan is idle, so
 * the chip switches to a countdown to the next reset — that is the moment
 * worth switching back — and drops to a muted style so it never reads as the
 * current model's own consumption.
 */
window.__ModuleLoader__.load({
	id: "@owenzhao_is_here/dsh-minimax-usage",
	factory: (require) => {
		const React = require("react");
		const ReactDOM = require("react-dom");
		const h = React.createElement;
		const { useCallback, useEffect, useLayoutEffect, useRef, useState } = React;

		const NS = "minimax-usage";
		const ROUTE = "/minimax-usage";
		const POLL_MS = 60_000;
		/** Retry after a failed read; doubles from here up to POLL_MS. */
		const RETRY_MS = 2_000;
		const TICK_MS = 30_000;
		/**
		 * MiniMax's own limits, in hours.
		 *
		 * The API's window is cut short when the daily reset lands inside it:
		 * the five-hour coding window that starts at 20:00 ends at midnight, so
		 * the API reports a four-hour window there. MiniMax Code still calls
		 * it a five-hour limit, and so does this plugin.
		 */
		const WINDOW_HOURS = { general: 5, video: 24 };

		const DICTS = {
			zh: {
				"label.window": "{hours} 小时限额",
				"label.used": "已用 {percent}%",
				"label.total": "总额 100%",
				"label.weekly": "周限额",
				"label.unlimited": "无限制",
				"label.updated": "更新时间",
				"label.model": "当前模型",
				"label.idle": "当前模型不在 MiniMax 套餐内，这条限额没有在涨",
				"label.error": "MiniMax 用量读取失败",
				"chip.error": "MiniMax 用量异常",
				"resetIn": "{hours}小时{minutes}分后重置",
				"resetInHours": "{hours}小时后重置",
				"resetInMinutes": "{minutes}分钟后重置",
				"shortIn": "{hours}小时{minutes}分",
				"shortInHours": "{hours}小时",
				"shortInMinutes": "{minutes}分",
				"resetDone": "已重置"
			},
			en: {
				"label.window": "{hours}-hour limit",
				"label.used": "{percent}% used",
				"label.total": "total 100%",
				"label.weekly": "Weekly limit",
				"label.unlimited": "unlimited",
				"label.updated": "Updated",
				"label.model": "Current model",
				"label.idle": "The current model is not on the MiniMax plan, so this limit is not moving",
				"label.error": "MiniMax usage unavailable",
				"chip.error": "MiniMax usage error",
				"resetIn": "resets in {hours}h {minutes}m",
				"resetInHours": "resets in {hours}h",
				"resetInMinutes": "resets in {minutes}m",
				"shortIn": "{hours}h {minutes}m",
				"shortInHours": "{hours}h",
				"shortInMinutes": "{minutes}m",
				"resetDone": "reset"
			}
		};

		/** Identity translation until the Client locale service hands one over. */
		let translate = (key, params) => {
			const template = DICTS.zh[key] ?? DICTS.en[key] ?? key;
			if (params === undefined) return template;
			return template.replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
		};
		const t = (key, params) => translate(key, params);

		const CSS = `
.mmu-chip {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	height: 24px;
	padding: 0 8px;
	border-radius: 999px;
	border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.25));
	background: var(--dsw-alias-bg-layer-2, transparent);
	color: var(--dsw-alias-label-secondary, inherit);
	font-size: 11px;
	line-height: 1;
	cursor: pointer;
	white-space: nowrap;
}
.mmu-chip:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12)); }
.mmu-chip[data-state="error"] { color: var(--dsw-alias-state-error-primary, #d64545); }
/* Idle reads like the composer's own secondary text, not like a disabled hint. */
.mmu-chip[data-state="idle"] { color: var(--dsw-alias-label-secondary, inherit); border-style: dashed; }
.mmu-chip[data-state="ready"] { color: var(--dsw-alias-state-success-primary, #2f9e44); }
.mmu-name { color: var(--dsw-alias-label-secondary, inherit); }
.mmu-chip[data-state="idle"] .mmu-name { color: var(--dsw-alias-label-tertiary, inherit); }
/* The live number carries the chip, so it reads as text, not as a hint. */
.mmu-chip[data-state="active"] .mmu-value { color: var(--dsw-alias-label-primary, inherit); }
.mmu-bar { width: 26px; height: 4px; border-radius: 2px; overflow: hidden; background: var(--dsw-alias-bg-layer-4, rgba(127, 127, 127, 0.22)); }
.mmu-bar > i { display: block; height: 100%; border-radius: 2px; background: var(--dsw-alias-state-success-primary, #2f9e44); transition: width 240ms ease; }
.mmu-bar[data-tone="warn"] > i { background: var(--dsw-alias-state-warn-primary, #d9a60b); }
.mmu-bar[data-tone="error"] > i { background: var(--dsw-alias-state-error-primary, #d64545); }
.mmu-card {
	position: fixed;
	z-index: 80;
	box-sizing: border-box;
	min-width: 268px;
	max-width: calc(100vw - 24px);
	padding: 12px 14px;
	border-radius: 12px;
	border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.2));
	background: var(--dsw-alias-bg-layer-3, #fff);
	box-shadow: 0 10px 30px rgba(0, 0, 0, 0.18);
	color: var(--dsw-alias-label-primary, inherit);
	font-size: 12px;
	line-height: 1.5;
}
.mmu-row { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 18px; padding: 3px 0; }
.mmu-row > span:first-child { min-width: 0; color: var(--dsw-alias-label-secondary, inherit); }
.mmu-row > span:last-child { margin-left: auto; color: var(--dsw-alias-label-primary, inherit); font-variant-numeric: tabular-nums; }
.mmu-note { padding-top: 2px; color: var(--dsw-alias-label-dimmed, inherit); font-size: 11px; }
.mmu-sep { height: 1px; margin: 8px 0; background: var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.2)); }
.mmu-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 4px; }
.mmu-head strong { font-weight: 600; }
.mmu-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-success-primary, #2f9e44); }
.mmu-dot[data-tone="warn"] { background: var(--dsw-alias-state-warn-primary, #d9a60b); }
.mmu-dot[data-tone="error"] { background: var(--dsw-alias-state-error-primary, #d64545); }
.mmu-dot[data-tone="idle"] { background: var(--dsw-alias-state-idle-primary, #8a8f98); }
`;

		/** Pick the tone of a spend percentage: calm, warm, or hot. */
		function toneOf(percent) {
			if (percent >= 80) return "error";
			if (percent >= 50) return "warn";
			return "ok";
		}

		/** Split a remaining duration into whole hours and minutes. */
		function splitDuration(milliseconds) {
			const totalMinutes = Math.max(0, Math.floor(milliseconds / 60_000));
			return { hours: Math.floor(totalMinutes / 60), minutes: totalMinutes % 60 };
		}

		/** Render the countdown to the next window reset. */
		function resetText(resetAt, now) {
			const remaining = resetAt - now;
			if (!Number.isFinite(remaining) || remaining <= 0) return t("resetDone");
			const { hours, minutes } = splitDuration(remaining);
			if (hours === 0) return t("resetInMinutes", { minutes });
			if (minutes === 0) return t("resetInHours", { hours });
			return t("resetIn", { hours, minutes });
		}

		/** Render the countdown in the chip's short form. */
		function resetShort(resetAt, now) {
			const remaining = resetAt - now;
			if (!Number.isFinite(remaining) || remaining <= 0) return t("resetDone");
			const { hours, minutes } = splitDuration(remaining);
			if (hours === 0) return t("shortInMinutes", { minutes });
			if (minutes === 0) return t("shortInHours", { hours });
			return t("shortIn", { hours, minutes });
		}

		/** Read the host's cached quota snapshot. */
		async function load(refresh) {
			const response = await fetch(`${ROUTE}${refresh ? "?refresh=1" : ""}`, { headers: { accept: "application/json" } });
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			return await response.json();
		}

		/**
		 * Track the model the visible session runs on.
		 *
		 * The projection face publishes the durable selection, so the chip
		 * follows the user's own switch without polling for it.
		 */
		function useRoute(selection) {
			const [route, setRoute] = useState("");
			useEffect(() => {
				if (selection === undefined || selection === null) {
					setRoute("");
					return;
				}
				const read = () => {
					const next = selection.getSnapshot()?.next;
					setRoute(next === undefined || next === null ? "" : `${next.provider}/${next.model}`);
				};
				const off = selection.subscribe(read);
				read();
				return off;
			}, [selection]);
			return route;
		}

		function UsageChip({ selection }) {
			const [snapshot, setSnapshot] = useState(null);
			const [open, setOpen] = useState(false);
			const [placement, setPlacement] = useState(null);
			const [viewTick, setViewTick] = useState(0);
			const [now, setNow] = useState(() => Date.now());
			const button = useRef(null);
			const card = useRef(null);
			const rolled = useRef(0);
			const route = useRoute(selection);

			const pull = useCallback(async (refresh) => {
				let next;
				try {
					next = await load(refresh);
				} catch (error) {
					next = { ok: false, error: error instanceof Error ? error.message : String(error) };
				}
				setSnapshot(next);
				return next;
			}, []);

			useEffect(() => {
				let cancelled = false;
				let timer;
				let failures = 0;
				const poll = async (refresh) => {
					const next = await pull(refresh);
					if (cancelled) return;
					failures = next.ok === true ? 0 : failures + 1;
					// A failed read retries on its own, backing off up to the normal
					// poll interval — the chip heals without a click.
					const delay = failures === 0 ? POLL_MS : Math.min(POLL_MS, RETRY_MS * 2 ** (failures - 1));
					timer = setTimeout(() => void poll(failures > 0), delay);
				};
				void poll(false);
				return () => {
					cancelled = true;
					clearTimeout(timer);
				};
			}, [pull]);

			useEffect(() => {
				const timer = setInterval(() => setNow(Date.now()), TICK_MS);
				return () => clearInterval(timer);
			}, []);

			/**
			 * Follow the window rollover.
			 *
			 * The quota's window ends on MiniMax's clock, and the last read
			 * before that moment still points at the window that just closed.
			 * Asking for a fresh quota right at the reset keeps the countdown
			 * on the new window instead of parking it at zero until the next
			 * poll happens to land.
			 */
			useEffect(() => {
				const resetAt = snapshot?.plan?.resetAt;
				if (typeof resetAt !== "number" || resetAt <= 0) return;
				const delay = resetAt - Date.now();
				if (delay > 0) {
					const timer = setTimeout(() => void pull(true), delay + 1_000);
					return () => clearTimeout(timer);
				}
				if (rolled.current === resetAt) return;
				rolled.current = resetAt;
				void pull(true);
			}, [snapshot, pull]);

			/**
			 * Place the card next to the chip, and keep it on the screen.
			 *
			 * The chip sits where the composer puts it, so a card merely
			 * aligned with it runs off the left edge on a narrow phone
			 * screen. The card's real size is therefore measured once it is
			 * mounted, and its edges are clamped into the viewport; when the
			 * chip sits too low for a card above it, the card opens below.
			 */
			useLayoutEffect(() => {
				if (!open) {
					setPlacement(null);
					return;
				}
				const chipRect = button.current?.getBoundingClientRect();
				const cardNode = card.current;
				if (chipRect === undefined || cardNode === null) return;
				// The visible band, which is shorter than the window while a
				// phone keyboard is up.
				const viewport = window.visualViewport;
				const viewLeft = viewport?.offsetLeft ?? 0;
				const viewTop = viewport?.offsetTop ?? 0;
				const viewWidth = viewport?.width ?? document.documentElement.clientWidth ?? window.innerWidth;
				const viewHeight = viewport?.height ?? document.documentElement.clientHeight ?? window.innerHeight;
				const margin = 12;
				const gap = 8;
				const cardWidth = cardNode.offsetWidth;
				const cardHeight = cardNode.offsetHeight;
				// Aligned with the chip's right edge, then pulled back on screen.
				const cardLeft = Math.min(
					Math.max(chipRect.right - cardWidth, viewLeft + margin),
					Math.max(viewLeft + margin, viewLeft + viewWidth - margin - cardWidth)
				);
				const above = chipRect.top - gap - cardHeight;
				const below = chipRect.bottom + gap;
				const cardTop =
					above >= viewTop + margin
						? above
						: Math.min(below, Math.max(viewTop + margin, viewTop + viewHeight - margin - cardHeight));
				setPlacement((previous) =>
					previous !== null && previous.left === cardLeft && previous.top === cardTop ? previous : { left: cardLeft, top: cardTop }
				);
			}, [open, snapshot, route, now, viewTick]);

			/**
			 * Follow the viewport.
			 *
			 * A phone rotates, and its URL bar slides in and out; both move
			 * the chip and change how much room the card has, so the card is
			 * placed again rather than left where it was.
			 */
			useEffect(() => {
				if (!open) return;
				const bump = () => setViewTick((value) => value + 1);
				window.addEventListener("resize", bump);
				window.addEventListener("orientationchange", bump);
				window.visualViewport?.addEventListener("resize", bump);
				return () => {
					window.removeEventListener("resize", bump);
					window.removeEventListener("orientationchange", bump);
					window.visualViewport?.removeEventListener("resize", bump);
				};
			}, [open]);

			useEffect(() => {
				if (!open) return;
				const away = (event) => {
					if (card.current?.contains(event.target) === true) return;
					if (button.current?.contains(event.target) === true) return;
					setOpen(false);
				};
				const escape = (event) => {
					if (event.key === "Escape") setOpen(false);
				};
				document.addEventListener("mousedown", away, true);
				document.addEventListener("keydown", escape);
				return () => {
					document.removeEventListener("mousedown", away, true);
					document.removeEventListener("keydown", escape);
				};
			}, [open]);

			if (snapshot === null) return null;
			if (snapshot.ok !== true) {
				return h(
					"button",
					{
						type: "button",
						className: "mmu-chip",
						"data-state": "error",
						title: `${t("label.error")}: ${snapshot.error ?? ""}`,
						onClick: () => void pull(true)
					},
					t("chip.error")
				);
			}

			const plan = snapshot.plan;
			const used = plan.usedPercent ?? 0;
			const tone = toneOf(used);
			// The plan's own limit wins over the API's window, which the daily
			// reset can cut short.
			const windowHours = WINDOW_HOURS[plan.model] ?? plan.windowHours;
			const [provider = "", model = ""] = route.split("/");
			// An unknown route keeps the spend view: the plan's numbers stay
			// true either way, and only a known other route means "idle".
			const onMiniMax = route === "" || provider.toLowerCase().startsWith("minimax");
			// The window that has just rolled over is the moment worth switching
			// back to the plan, so the idle chip says so instead of counting down.
			const resetDone = plan.resetAt - now <= 0;
			const countdown = resetDone ? t("resetDone") : resetShort(plan.resetAt, now);

			const chip = h(
				"button",
				{
					type: "button",
					className: "mmu-chip",
					ref: button,
					"data-state": onMiniMax ? "active" : resetDone ? "ready" : "idle",
					"aria-expanded": open,
					title: onMiniMax
						? `${t("label.window", { hours: windowHours })} · ${t("label.used", { percent: used })}`
						: `${t("label.window", { hours: windowHours })} · ${t("label.used", { percent: used })} · ${resetText(plan.resetAt, now)}`,
					onClick: () => {
						const next = !open;
						setOpen(next);
						if (next) void pull(true);
					}
				},
				h("span", { className: "mmu-name" }, "MiniMax"),
				onMiniMax
					? h("span", { className: "mmu-bar", "data-tone": tone }, h("i", { style: { width: `${Math.min(100, Math.max(0, used))}%` } }))
					: null,
				h("span", { className: "mmu-value" }, onMiniMax ? `${used}%` : countdown)
			);

			if (!open) return chip;

			const weekly = plan.weekly ?? {};
			const cardNode = h(
				"div",
				{
					className: "mmu-card",
					ref: card,
					// Hidden until the card has been measured and placed, so it
					// never shows up for a frame at the wrong spot.
					style: {
						left: `${placement?.left ?? 0}px`,
						top: `${placement?.top ?? 0}px`,
						visibility: placement === null ? "hidden" : "visible"
					}
				},
				h(
					"div",
					{ className: "mmu-head" },
					h("strong", null, "MiniMax"),
					h("span", { className: "mmu-dot", "data-tone": onMiniMax ? tone : "idle" })
				),
				h("div", { className: "mmu-row" }, h("span", null, t("label.window", { hours: windowHours })), h("span", null, t("label.used", { percent: used }))),
				h(
					"div",
					{ className: "mmu-row" },
					h("span", null, resetText(plan.resetAt, now)),
					h("span", null, t("label.total"))
				),
				h(
					"div",
					{ className: "mmu-row" },
					h("span", null, t("label.weekly")),
					h("span", null, weekly.unlimited === true ? t("label.unlimited") : t("label.used", { percent: weekly.usedPercent ?? 0 }))
				),
				h("div", { className: "mmu-sep" }),
				h("div", { className: "mmu-row" }, h("span", null, t("label.model")), h("span", null, model === "" ? "—" : model)),
				onMiniMax ? null : h("div", { className: "mmu-note" }, t("label.idle")),
				h("div", { className: "mmu-row" }, h("span", null, t("label.updated")), h("span", null, new Date(snapshot.updatedAt ?? Date.now()).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })))
			);

			return h(React.Fragment, null, chip, ReactDOM.createPortal(cardNode, document.body));
		}

		function apply(ctx) {
			try {
				if (ctx.locale !== undefined && typeof ctx.locale.register === "function") {
					try {
						const dispose = ctx.locale.register(NS, DICTS);
						ctx.effect(() => dispose, "minimax-usage: locale");
						translate = ctx.locale.bind(NS);
					} catch (error) {
						// Re-registering an existing namespace keeps the previous dictionary.
					}
				}
			} catch (error) {
				// Locale is a convenience; the built-in Chinese copy still renders.
			}

			const style = document.createElement("style");
			style.setAttribute("data-dsh-minimax-usage", "");
			style.textContent = CSS;
			document.head.appendChild(style);
			ctx.effect(() => () => style.remove(), "minimax-usage: styles");

			const register = (slot) =>
				ctx.slots.inject(slot, () =>
					ctx.slots.register(
						{
							name: slot,
							id: "minimax-usage",
							locale: NS,
							order: 20,
							// The session's own model selection, so the chip can tell
							// whether the plan is the one being spent right now.
							inject: (sessionId) => {
								const sessions = ctx.get("sessions");
								const binding = sessions?.binding(sessionId);
								return { selection: binding?.session.projections.faceOf("modelSelection") };
							}
						},
						UsageChip
					)
				);

			try {
				register("conversation.input.right");
			} catch (error) {
				try {
					register("conversation.input.left");
				} catch (inner) {
					// No composer slot in this host; the plugin stays dormant.
				}
			}
		}

		return {
			inject: ["slots", "locale"],
			apply
		};
	}
});
