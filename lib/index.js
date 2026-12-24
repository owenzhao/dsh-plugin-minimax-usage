/**
 * Host half of @owenzhao_is_here/dsh-minimax-usage.
 *
 * MiniMax's coding plan meters its own quota: a rolling five-hour window plus
 * a weekly window. Neither number lives in the DSH session log, so this half
 * asks MiniMax for the quota, keeps the answer warm, and serves it on one
 * route the browser half polls:
 *
 *   GET /minimax-usage             → the cached snapshot
 *   GET /minimax-usage?refresh=1   → the snapshot after one fresh read
 *
 * The API key never leaves the host: it is resolved from the credential seam
 * on every read, so a rotated key applies without a restart.
 */
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

const ROUTE = "/minimax-usage";
const ENDPOINT = "https://api.minimaxi.com/v1/coding_plan/remains";
const KEY_REF = "MINIMAX_CN_API_KEY";
const DEFAULT_POLL_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 10_000;

/** Read one plan entry out of the `model_remains` list. */
function planOf(entry) {
	const remaining = entry.current_interval_remaining_percent ?? 0;
	const weeklyRemaining = entry.current_weekly_remaining_percent ?? 0;
	return {
		model: entry.model_name,
		usedPercent: Math.max(0, 100 - remaining),
		remainingPercent: remaining,
		// The window the API reports: the daily reset can cut it short, so the
		// browser half knows the plan's own limit from the plan itself.
		windowHours: Math.round(((entry.end_time ?? 0) - (entry.start_time ?? 0)) / 3_600_000),
		resetAt: entry.end_time ?? 0,
		weekly: {
			usedPercent: Math.max(0, 100 - weeklyRemaining),
			remainingPercent: weeklyRemaining,
			unlimited: weeklyRemaining >= 100 && (entry.current_weekly_total_count ?? 0) === 0,
			resetAt: entry.weekly_end_time ?? 0
		}
	};
}

/** Normalize the API payload into the snapshot the browser half reads. */
function normalize(payload) {
	const entries = Array.isArray(payload?.model_remains) ? payload.model_remains : [];
	const text = entries.find((entry) => entry.model_name === "general") ?? entries[0];
	if (text === undefined) throw new Error("MiniMax quota response carries no plan");
	return {
		ok: true,
		updatedAt: Date.now(),
		plan: planOf(text),
		video: entries.find((entry) => entry.model_name === "video") !== undefined ? planOf(entries.find((entry) => entry.model_name === "video")) : null
	};
}

/** Keep the cause of a failed fetch visible, because its message alone is just "fetch failed". */
function describeError(error) {
	if (!(error instanceof Error)) return String(error);
	const cause = error.cause;
	return cause instanceof Error && cause.message && cause.message !== error.message
		? `${error.message}: ${cause.message}`
		: error.message;
}

/** One GET that bypasses the process-wide proxy dispatcher installed by the host. */
function requestJsonDirect(url, headers, timeoutMs) {
	return new Promise((resolve, reject) => {
		const target = new URL(url);
		const request = (target.protocol === "https:" ? httpsRequest : httpRequest)(
			target,
			{ method: "GET", headers, signal: AbortSignal.timeout(timeoutMs) },
			(response) => {
				const chunks = [];
				response.on("data", (chunk) => chunks.push(chunk));
				response.on("error", reject);
				response.on("end", () => {
					const status = response.statusCode ?? 0;
					if (status < 200 || status >= 300) {
						reject(new Error(`MiniMax quota request failed: HTTP ${status}`));
						return;
					}
					try {
						resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
					} catch (error) {
						reject(error);
					}
				});
			}
		);
		request.on("error", reject);
		request.end();
	});
}

/**
 * Install the quota route and the poll that keeps it warm.
 *
 * @param ctx - the plugin context.
 * @param config - `pollIntervalMs`, `timeoutMs`, `endpoint`, `credentialRef`.
 */
export function apply(ctx, config = {}) {
	const pollMs = config.pollIntervalMs ?? DEFAULT_POLL_MS;
	const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const endpoint = config.endpoint ?? ENDPOINT;
	const keyRef = config.credentialRef ?? KEY_REF;

	let snapshot = { ok: false, updatedAt: 0, plan: null, error: null };
	let inflight = null;

	/** Resolve the API key from the credential seam, then the environment. */
	async function readKey() {
		const credentials = ctx.get("credentials");
		const hit = credentials !== void 0 ? await credentials.resolve(keyRef) : undefined;
		const value = hit?.value ?? process.env[keyRef];
		return typeof value === "string" && value !== "" ? value : undefined;
	}

	/** Ask MiniMax for the current plan quota. */
	async function readQuota() {
		const key = await readKey();
		if (key === undefined) throw new Error(`no credential for ${keyRef}`);
		const headers = {
			accept: "application/json",
			authorization: `Bearer ${key}`,
			"x-api-key": key
		};
		let response;
		let payload;
		try {
			response = await fetch(endpoint, {
				method: "GET",
				headers,
				signal: AbortSignal.timeout(timeoutMs)
			});
		} catch (error) {
			// The host sends fetch through its process-wide proxy. If that proxy is not
			// listening, the connection is refused before its own rules ever run; the
			// quota endpoint is reachable directly, so give the request one direct retry.
			try {
				payload = await requestJsonDirect(endpoint, headers, timeoutMs);
			} catch (directError) {
				throw new Error(`${describeError(error)}; direct retry: ${describeError(directError)}`);
			}
		}
		if (response !== undefined) {
			if (!response.ok) throw new Error(`MiniMax quota request failed: HTTP ${response.status}`);
			payload = await response.json();
		}
		const status = payload?.base_resp?.status_code;
		if (status !== 0) throw new Error(payload?.base_resp?.status_msg ?? "MiniMax quota request failed");
		return normalize(payload);
	}

	/** Refresh the cached snapshot; one read at a time, the last answer wins. */
	async function refresh() {
		if (inflight !== null) return inflight;
		inflight = readQuota()
			.then((next) => {
				snapshot = next;
				return snapshot;
			})
			.catch((error) => {
				snapshot = { ok: false, updatedAt: Date.now(), plan: snapshot.plan, error: error instanceof Error ? error.message : String(error) };
				return snapshot;
			})
			.finally(() => {
				inflight = null;
			});
		return inflight;
	}

	// Wait for the credential store as well: at startup the webServer is active
	// before the store has finished loading, and a read that runs in that gap
	// finds no key and poisons the first snapshot with an error chip.
	ctx.inject(["webServer", "credentials"], (scoped) => {
		const dispose = scoped.webServer.register({
			kind: "exact",
			path: ROUTE,
			handler: (req, res) => {
				const url = new URL(req.url ?? "/", "http://dsh");
				const done = (payload) => {
					res.setHeader("content-type", "application/json; charset=utf-8");
					res.setHeader("cache-control", "no-store");
					res.end(JSON.stringify(payload));
				};
				if (req.method !== "GET") {
					res.statusCode = 405;
					done({ ok: false, error: "method not allowed" });
					return;
				}
				if (url.searchParams.get("refresh") === "1" || snapshot.updatedAt === 0) {
					// No read has landed yet (or the card asked for a fresh one): wait
					// for the in-flight read instead of handing the browser the empty
					// placeholder, which would show up as an error chip.
					refresh().then(done, (error) => done({ ok: false, error: String(error) }));
					return;
				}
				done(snapshot);
			}
		});
		const timer = setInterval(() => {
			void refresh();
		}, pollMs);
		timer.unref?.();
		void refresh();
		scoped.effect(
			() => () => {
				clearInterval(timer);
				dispose();
			},
			"minimax-usage: quota route and poll"
		);
	});
}
