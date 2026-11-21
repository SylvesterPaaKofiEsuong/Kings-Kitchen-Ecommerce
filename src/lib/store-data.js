/**
 * King's Kitchen — data layer.
 * Same exports as before; everything now goes through the ASP.NET API.
 * Case conversion (camelCase <-> snake_case) is done by '@/lib/api', so responses arrive in snake_case.
 */

import { api, asList, getToken, HttpError } from '@/lib/api';

const FALLBACK_DELIVERY_FEE = 40;
let cachedStore = null;
const enc = encodeURIComponent;

/** { a: 1, b: '', c: false } -> "?a=1" (empty and false values are left out) */
function qs(params = {}) {
  const sp = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '' || value === false) return;
    sp.set(key, String(value));
  });
  const text = sp.toString();
  return text ? `?${text}` : '';
}

// ---------- shape fixes: the few places the API's names differ from what the UI uses ----------

const mapOrder = (o) =>
  o && {
    ...o,
    created_date: o.created_at,
    items: (o.items ?? []).map((i) => ({ ...i, order_id: o.id })),
  };

const mapMessage = (m) => m && { ...m, created_date: m.created_at };

const mapNotification = (n) =>
  n && {
    ...n,
    created_date: n.created_at,
    message: n.body,
    read: n.is_read,
    order_id: n.reference_id,
  };

const mapCustomer = (c) => c && { ...c, created_date: c.joined_at };
const mapInquiry = (c) => c && { ...c, created_date: c.created_at };

// ---------- list helper ----------

/** The API returns pages of up to 100. This walks every page so callers still get one plain array. */
async function fetchAll(path, query = {}, options = {}, { maxPages = 20 } = {}) {
  const items = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const res = await api(`${path}${qs({ ...query, page, pageSize: 100 })}`, options);
    items.push(...asList(res));
    if (!res?.has_next_page) break;
  }
  return items;
}

// Kept for any page that still filters a list in the browser. The server now does the filtering.
export const filterProducts = (products, params = {}) => {
  const { q, category, brands, maxPrice, inStock, featured, sort } = params;
  let list = [...products];
  if (featured) list = list.filter((p) => p.featured);
  if (category) list = list.filter((p) => p.category_slug === category);
  if (brands?.length) list = list.filter((p) => brands.includes(p.brand));
  if (maxPrice) list = list.filter((p) => p.price <= Number(maxPrice));
  if (inStock) list = list.filter((p) => (p.stock ?? 0) > 0);
  if (q) {
    const lq = q.toLowerCase();
    list = list.filter((p) =>
      [p.name, p.brand, p.category_slug, p.description].some((v) => v?.toLowerCase().includes(lq))
    );
  }
  switch (sort) {
    case 'price_asc': list.sort((a, b) => a.price - b.price); break;
    case 'price_desc': list.sort((a, b) => b.price - a.price); break;
    case 'newest': list.sort((a, b) => new Date(b.created_date) - new Date(a.created_date)); break;
    default: list.sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0)); break;
  }
  return list;
};

// ---------------- Catalog (public: the token is sent when there is one, so admins see hidden items) ----------------

export const getCategories = async () => {
  const list = asList(await api('/categories', { auth: 'optional' }));
  return [...list].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
};

export const getProducts = async (params = {}) => {
  const { q, category, brands, maxPrice, inStock, featured, sort, includeInactive } = params;
  return fetchAll(
    '/products',
    {
      q,
      category,
      brands: Array.isArray(brands) ? brands.join(',') : brands,
      maxPrice,
      inStock,
      featured,
      sort,
      includeInactive,                                   // honoured for admins only
    },
    { auth: 'optional' }
  );
};

export const getProductBySlug = async (slug) => {
  try {
    return await api(`/products/${enc(slug)}`, { auth: 'optional' });
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return null;
    throw err;
  }
};

// The API looks products up by slug, so a lookup by id searches the list (admin edit screens).
export const getProduct = async (id) => {
  const all = await getProducts({ includeInactive: true });
  return all.find((p) => p.id === id) || null;
};

/** Admin product form -> API request. Blank rows are dropped and numbers are made real numbers. */
function toProductRequest(d = {}) {
  const compare = d.compare_at_price ?? d.compareAtPrice;
  const images = Array.isArray(d.images) ? d.images : String(d.images ?? '').split(/[\n,]/);

  return {
    name: d.name,
    brand: d.brand || null,
    slug: d.slug || null,
    categorySlug: d.category_slug ?? d.categorySlug,
    description: d.description ?? null,
    price: Number(d.price),
    compareAtPrice: compare === '' || compare == null || Number(compare) <= 0 ? null : Number(compare),
    stock: Number(d.stock ?? 0),
    featured: Boolean(d.featured),
    badge: d.badge || null,
    images: images.map((i) => String(i).trim()).filter(Boolean),
    specs: (d.specs ?? [])
      .filter((s) => s?.label?.trim() && s?.value?.trim())
      .map((s) => ({ label: s.label.trim(), value: s.value.trim() })),
    variations: (d.variations ?? [])
      .map((v) => ({
        name: v.name?.trim(),
        options: (v.options ?? [])
          .filter((o) => o?.label?.trim())
          .map((o) => ({
            label: o.label.trim(),
            priceDelta: Number(o.price_delta ?? o.priceDelta ?? 0),
            stock: Number(o.stock ?? 0),
          })),
      }))
      .filter((v) => v.name && v.options.length > 0),
    isActive: d.is_active ?? d.isActive ?? true,
  };
}

export const createProduct = async (data) =>
  api('/products', { method: 'POST', body: toProductRequest(data) });

export const updateProduct = async (id, data) =>
  api(`/products/${enc(id)}`, { method: 'PUT', body: toProductRequest(data) });

export const deleteProduct = async (id) => api(`/products/${enc(id)}`, { method: 'DELETE' });

export const createCategory = async (data) =>
  api('/categories', {
    method: 'POST',
    body: {
      name: data.name,
      slug: data.slug || null,
      description: data.description || null,
      imageUrl: data.image_url ?? data.imageUrl ?? null,
      sortOrder: Number(data.sort_order ?? data.sortOrder ?? 0),
    },
  });

export const updateCategory = async (id, data) =>
  api(`/categories/${enc(id)}`, {
    method: 'PUT',
    body: {
      name: data.name,
      description: data.description || null,
      imageUrl: data.image_url ?? data.imageUrl ?? null,
      sortOrder: Number(data.sort_order ?? data.sortOrder ?? 0),
    },
  });

// ---------------- Store settings ----------------

export async function getStoreSettings() {
  if (cachedStore) return cachedStore;
  try {
    const s = await api('/store', { auth: false });
    const fee = Number(s?.delivery_fee);
    cachedStore = {
      delivery_fee: Number.isFinite(fee) ? fee : FALLBACK_DELIVERY_FEE,
      processing_fee_percent: Number(s?.processing_fee_percent) || 0,
      pickup_locations: s?.pickup_locations ?? [],
    };
  } catch {
    cachedStore = { delivery_fee: FALLBACK_DELIVERY_FEE, processing_fee_percent: 0, pickup_locations: [] };
  }
  return cachedStore;
}

export async function getDeliveryFee() {
  return (await getStoreSettings()).delivery_fee;
}

export const getPickupLocations = async () => (await getStoreSettings()).pickup_locations;

/** @deprecated Prefer getDeliveryFee(); kept as a numeric fallback for first paint. */
export const DELIVERY_FEE = FALLBACK_DELIVERY_FEE;

// ---------------- Orders ----------------

/** "Capacity: 2.0 L, Colour: Red" -> [{ name: 'Capacity', label: '2.0 L' }, ...] */
function parseVariation(text) {
  if (!text || typeof text !== 'string') return [];
  return text
    .split(/,\s*/)
    .map((part) => {
      const i = part.indexOf(':');
      return i < 0 ? null : { name: part.slice(0, i).trim(), label: part.slice(i + 1).trim() };
    })
    .filter(Boolean);
}

/**
 * The server prices everything itself, so prices, fees and totals sent from here are ignored.
 * Only WHAT is being bought and WHERE it goes is sent.
 */
export const createOrderWithItems = async ({ customer = {}, items = [] }) => {
  const c = customer;
  const body = {
    customer: {
      fullName: c.customer_name ?? c.full_name ?? c.fullName ?? c.name ?? '',
      phone: c.customer_phone ?? c.phone ?? '',
      email: c.customer_email ?? c.email ?? '',
    },
    fulfillmentType: c.fulfillment_type ?? c.fulfillmentType ?? 'accra_delivery',
    deliveryAddress: c.delivery_address ?? c.deliveryAddress ?? null,
    pickupLocation: c.pickup_location ?? c.pickupLocation ?? null,
    orderNote: c.order_note ?? c.orderNote ?? null,
    items: items.map((i) => ({
      productId: i.product_id ?? i.productId,
      variationSelections: i.variation_selections ?? i.variationSelections ?? parseVariation(i.variation),
      quantity: i.quantity,
    })),
  };
  return mapOrder(await api('/orders', { method: 'POST', body }));
};

export const getOrders = async (params = {}) => {
  const list = await fetchAll('/orders', {
    orderStatus: params.order_status ?? params.orderStatus,
    paymentStatus: params.payment_status ?? params.paymentStatus,
    deliveryStatus: params.delivery_status ?? params.deliveryStatus,
    q: params.q,
  });
  return list.map(mapOrder).sort((a, b) => new Date(b.created_date) - new Date(a.created_date));
};

export const getOrder = async (id) => {
  try {
    return mapOrder(await api(`/orders/${enc(id)}`));
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return null;
    throw err;
  }
};

/** Admin: change order / payment / delivery status. Delivery moves one step at a time. */
export const updateOrder = async (id, data = {}) => {
  const body = {};
  const orderStatus = data.order_status ?? data.orderStatus;
  const paymentStatus = data.payment_status ?? data.paymentStatus;
  const deliveryStatus = data.delivery_status ?? data.deliveryStatus;
  if (orderStatus) body.orderStatus = orderStatus;
  if (paymentStatus) body.paymentStatus = paymentStatus;
  if (deliveryStatus) body.deliveryStatus = deliveryStatus;
  if (data.note) body.note = data.note;
  return mapOrder(await api(`/orders/${enc(id)}`, { method: 'PUT', body }));
};

/** Customer or admin, only while the order is still unpaid. */
export const cancelOrder = async (id) =>
  mapOrder(await api(`/orders/${enc(id)}/cancel`, { method: 'POST' }));

// Items now travel inside the order itself.
export const getOrderItems = async (order_id) => {
  const order = await getOrder(order_id);
  return [...(order?.items ?? [])].sort((a, b) => (a.product_name || '').localeCompare(b.product_name || ''));
};

// ---------------- Payments (Paystack) ----------------

export const initializePayment = async (orderId) =>
  api('/payments/initialize', {
    method: 'POST',
    body: { orderId, callbackUrl: `${window.location.origin}/payment-return` },
  });

/** Creates the Paystack checkout and sends the customer there. */
export const startPayment = async (orderId) => {
  const { authorization_url } = await initializePayment(orderId);
  window.location.assign(authorization_url);
};

/** Asks the server to check with Paystack. The browser's word that it paid is never trusted. */
export const verifyPayment = async (reference) => {
  const r = await api(`/payments/verify/${enc(reference)}`);
  return { verified: r.verified, payment_status: r.payment_status, order: mapOrder(r.order) };
};

// ---------------- Order messages ----------------

function normalizeMessage(msg) {
  if (!msg) return msg;
  const role = msg.sender_role || msg.sender || '';
  const sender = role === 'admin' ? 'admin' : 'customer';
  return { ...msg, sender, sender_role: role || sender };
}

export const getMessages = async (order_id) => {
  const list = asList(await api(`/orders/${enc(order_id)}/messages`));
  return list
    .map(mapMessage)
    .map(normalizeMessage)
    .sort((a, b) => new Date(a.created_date) - new Date(b.created_date));
};

// The sender's name and role come from the signed-in account on the server, so only the text is sent.
export const sendMessage = async (data) =>
  normalizeMessage(
    mapMessage(
      await api(`/orders/${enc(data.order_id)}/messages`, {
        method: 'POST',
        body: { body: data.body },
      })
    )
  );

// ---------------- Notifications ----------------

export const getNotifications = async () => {
  const res = await api('/notifications?limit=30');
  return asList(res).map(mapNotification);
};

/** Admin announcement. Leave user_id out to send it to every customer. */
export const createNotification = async (data) =>
  api('/notifications', {
    method: 'POST',
    body: {
      userId: data.user_id ?? data.userId ?? undefined,
      title: data.title,
      body: data.body ?? data.message ?? undefined,
    },
  });

export const deleteNotification = async (id) => api(`/notifications/${enc(id)}`, { method: 'DELETE' });

/** Pass ids to mark just those, or nothing to mark everything read. */
export const markAllRead = async (ids) =>
  api('/notifications/mark-read', { method: 'POST', body: ids?.length ? { ids } : {} });

// ---------------- Contact and admin lists ----------------

export const createContactInquiry = async (data) =>
  api('/contact', {
    method: 'POST',
    body: {
      fullName: data.full_name ?? data.fullName ?? data.name,
      email: data.email,
      phone: data.phone || undefined,
      subject: data.subject,
      message: data.message,
    },
  });

export const getContactInquiries = async () => (await fetchAll('/contact')).map(mapInquiry);

export const getCustomers = async () => (await fetchAll('/customers')).map(mapCustomer);

// ---------------- Live updates (polling) ----------------

const POLL_MS = 12000;
const NOTIFICATION_POLL_MS = 30000;

export function subscribe(entity, fn, extra = {}) {
  let cancelled = false;

  const tick = async () => {
    if (cancelled) return;
    try {
      if (entity === 'Notification') {
        if (!getToken()) return;                          // signed out: nothing to fetch
        fn({ type: 'poll', data: await getNotifications() });
      } else if (entity === 'OrderMessage' && extra.orderId) {
        fn({ type: 'poll', data: await getMessages(extra.orderId) });
      }
    } catch {
      /* swallow polling errors */
    }
  };

  tick();
  const intervalMs = extra.interval ?? (entity === 'Notification' ? NOTIFICATION_POLL_MS : POLL_MS);
  const timer = setInterval(tick, intervalMs);
  return () => {
    cancelled = true;
    clearInterval(timer);
  };
}