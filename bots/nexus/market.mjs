import config from "./config.json" with { type: "json" };
import { pick } from "./room.mjs";

export function createMarket(get, shard) {
	const cache = new Map();
	async function load(endpoint, res) {
		const query = new URLSearchParams({ shard });
		if (res) query.set("resourceType", res);
		const { list } = await get(`/api/game/market/${endpoint}?${query}`);
		if (!Array.isArray(list)) throw Error("未获取到市场数据");
		return list.map(({ _id: id, ...o }) =>
			endpoint === "orders-index"
				? { id, ...pick(o, "buying selling count") }
				: {
						id,
						...pick(
							o,
							"created active type resourceType amount remainingAmount totalAmount roomName",
						),
						price: o.price / config.marketPriceScale,
					},
		);
	}
	function cached(key, res) {
		const id = res ?? key;
		const prev = cache.get(id);
		if (prev && prev.until > Date.now()) return prev.data;
		const data = load(key, res)
			.then((list) => ({ list, at: Date.now() }))
			.catch(() => null);
		cache.set(id, { until: Date.now() + config.marketRefreshMs, data });
		return data;
	}
	return async (resource) => {
		const [index, own] = await Promise.all([cached("orders-index"), cached("my-orders")]);
		if (!index) return { own };
		if (!index.list.some((o) => o.id === resource)) return { own, index };
		return { own, index, orders: await cached("orders", resource) };
	};
}
