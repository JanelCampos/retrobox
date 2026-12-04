const PHONE = "51947629917";
const API = "./?api=";
const CATEGORY_ICONS = {
    "Juguetes": "✳",
    "Coleccionables": "◇",
    "Curiosidades": "✦",
    "Videojuegos": "▣",
    "Vintage": "◉"
};
const PRODUCT_ROWS_PER_PAGE = 2;
let lastProductsPerPage = 0;
const state = {
    products: [],
    sections: [],
    categories: [],
    query: "",
    category: "",
    condition: "",
    sort: "recent",
    visibleProductCount: 0,
    cart: readCart(),
    lastTrackedSearch: ""
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const money = value => new Intl.NumberFormat("es-PE", {
    style: "currency", currency: "PEN", minimumFractionDigits: 2
}).format(Number(value) || 0);
const productImage = product => product.image || "assets/retrobox-logo.png";

function readCart() {
    try {
        const saved = JSON.parse(localStorage.getItem("retrobox-cart") || "[]");
        return Array.isArray(saved) ? saved.filter(item => Number.isInteger(item.id)) : [];
    } catch (error) {
        console.warn("No se pudo recuperar el carrito guardado.", error);
        return [];
    }
}

async function request(action, options = {}) {
    const response = await fetch(`${API}${encodeURIComponent(action)}${options.query || ""}`, {
        method: options.method || "GET",
        headers: {
            ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
            ...(options.csrf ? { "X-CSRF-Token": state.csrf } : {})
        },
        body: options.body instanceof FormData
            ? options.body
            : options.body ? JSON.stringify(options.body) : undefined
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "No se pudo completar la solicitud.");
    return payload;
}

function track(type, details = {}) {
    request("event", { method: "POST", body: { type, ...details } })
        .catch(error => console.warn("No se pudo registrar la métrica de la tienda.", error));
}

function recordSearch(query) {
    if (query && query !== state.lastTrackedSearch) {
        track("search", { query, section: state.category });
        state.lastTrackedSearch = query;
    } else if (!query) {
        state.lastTrackedSearch = "";
    }
}

function pageUrl(overrides = {}) {
    const url = new URL(window.location.href);
    ["q", "section", "product"].forEach(key => url.searchParams.delete(key));
    const query = overrides.query ?? state.query;
    const category = overrides.category ?? state.category;
    const productId = overrides.productId;
    if (query) url.searchParams.set("q", query);
    if (category) url.searchParams.set("section", category);
    if (productId) url.searchParams.set("product", String(productId));
    return url.toString();
}

async function shareLink(title, text, url) {
    try {
        if (navigator.share) {
            await navigator.share({ title, text, url });
        } else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url);
            showToast("Enlace copiado. ¡Compártelo con quien colecciona contigo!");
        } else {
            window.prompt("Copia este enlace para compartir:", url);
        }
        track("share", { query: state.query, section: state.category });
    } catch (error) {
        if (error.name !== "AbortError") {
            console.error("No se pudo compartir el enlace.", error);
            showToast("No se pudo compartir. Inténtalo otra vez.");
        }
    }
}

function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(showToast.timeout);
    showToast.timeout = setTimeout(() => toast.classList.remove("visible"), 2800);
}

function escapeProductImage(img) {
    img.addEventListener("error", () => {
        img.src = "assets/retrobox-logo.png";
        img.classList.add("image-fallback");
    }, { once: true });
}

function filteredProducts() {
    const term = state.query.toLocaleLowerCase("es");
    const list = state.products.filter(product => {
        const matchesText = !term || [
            product.name, product.description, product.category, product.condition_label
        ].join(" ").toLocaleLowerCase("es").includes(term);
        return matchesText && (!state.category || product.category === state.category) &&
            (!state.condition || product.condition_label === state.condition);
    });
    if (state.sort === "price-low") list.sort((a, b) => a.price - b.price);
    if (state.sort === "price-high") list.sort((a, b) => b.price - a.price);
    return list;
}

function getProductsPerPage() {
    const columns = getComputedStyle($("#product-grid")).gridTemplateColumns.trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, columns) * PRODUCT_ROWS_PER_PAGE;
}

function resetProductPagination() {
    state.visibleProductCount = getProductsPerPage();
}

function renderCategories() {
    const managedSections = state.sections.filter(section => section.active_count > 0);
    const categories = (managedSections.length
        ? managedSections.map(section => section.name)
        : [...new Set(state.products.map(product => product.category))]).sort((a, b) => {
        const order = ["Juguetes", "Coleccionables", "Curiosidades", "Videojuegos", "Vintage"];
        return (order.indexOf(a) === -1 ? 99 : order.indexOf(a)) -
            (order.indexOf(b) === -1 ? 99 : order.indexOf(b)) || a.localeCompare(b, "es");
    });
    state.categories = categories;
    $("#category-list").innerHTML = categories.map(category => `
        <button class="category-card ${state.category === category ? "active" : ""}" data-category="${escapeHTML(category)}">
            <span class="category-icon">${CATEGORY_ICONS[category] || "✧"}</span>
            <strong>${escapeHTML(category)}</strong>
        </button>`).join("");
    $$(".category-card").forEach(button => button.addEventListener("click", () => {
        state.category = state.category === button.dataset.category ? "" : button.dataset.category;
        resetProductPagination();
        if (state.category) track("section_view", { section: state.category });
        syncAddress();
        render();
        $("#catalogo").scrollIntoView({ behavior: "smooth" });
    }));
}

function render() {
    renderCategories();
    const pageSize = getProductsPerPage();
    lastProductsPerPage = pageSize;
    if (state.visibleProductCount === 0) state.visibleProductCount = pageSize;
    const products = filteredProducts();
    const visibleProducts = products.slice(0, state.visibleProductCount);
    $("#result-count").textContent = `(${products.length})`;
    $("#product-grid").innerHTML = products.length ? visibleProducts.map(product => `
        <article class="product-card" data-product="${product.id}" tabindex="0" aria-label="Ver ${escapeHTML(product.name)}">
            <div class="product-photo">
                <img src="${escapeHTML(productImage(product))}" alt="${escapeHTML(product.name)}" loading="lazy">
                <span class="product-tag">${product.is_demo ? "Ejemplo editable" : escapeHTML(product.condition_label)}</span>
                <button class="product-share" data-share-product="${product.id}" aria-label="Compartir ${escapeHTML(product.name)}" title="Compartir artículo">↗</button>
                <button class="quick-add" data-add-product="${product.id}">+ Añadir a mi caja</button>
            </div>
            <div class="product-info">
                <p class="product-category">${escapeHTML(product.category)}</p>
                <h3 class="product-name">${escapeHTML(product.name)}</h3>
                <div class="product-bottom"><span class="product-price">${money(product.price)}</span><span class="product-condition">${escapeHTML(product.condition_label)}</span></div>
            </div>
        </article>`).join("") : `
        <div class="empty-state"><strong>No encontramos ese hallazgo.</strong>
            Prueba otra búsqueda o quita algún filtro para seguir explorando.</div>`;
    $$("#product-grid img").forEach(escapeProductImage);
    const remaining = products.length - visibleProducts.length;
    const loadMore = $("#catalog-load-more");
    loadMore.innerHTML = remaining > 0 ? `
        <p class="load-more-status">Mostrando ${visibleProducts.length} de ${products.length} artículos</p>
        <button class="button button-outline load-more-button" id="load-more-products" type="button">Ver más artículos <span aria-hidden="true">↓</span></button>` : "";
    $("#load-more-products")?.addEventListener("click", () => {
        state.visibleProductCount += pageSize;
        render();
    });
    renderActiveFilters();
    bindProductCards();
}

function renderActiveFilters() {
    const chips = [];
    if (state.query) chips.push(`<button class="filter-chip" data-clear="query">Búsqueda: “${escapeHTML(state.query)}” ×</button>`);
    if (state.category) chips.push(`<button class="filter-chip" data-clear="category">${escapeHTML(state.category)} ×</button>`);
    if (state.condition) chips.push(`<button class="filter-chip" data-clear="condition">${escapeHTML(state.condition)} ×</button>`);
    if (state.category) chips.push(`<button class="filter-chip" data-share-section>Compartir sección ↗</button>`);
    $("#active-filters").innerHTML = chips.join("");
    $$("[data-clear]").forEach(button => button.addEventListener("click", () => {
        state[button.dataset.clear] = "";
        resetProductPagination();
        if (button.dataset.clear === "query") $("#search-input").value = "";
        if (button.dataset.clear === "condition") $("#condition-filter").value = "";
        syncAddress();
        render();
    }));
    $("[data-share-section]")?.addEventListener("click", () =>
        shareLink(`RetroBox · ${state.category}`, `Mira los hallazgos de ${state.category} en RetroBox.`, pageUrl()));
}

function bindProductCards() {
    $$(".product-card").forEach(card => {
        card.querySelectorAll("img").forEach(escapeProductImage);
        card.addEventListener("click", event => {
            if (event.target.closest("button")) return;
            const product = state.products.find(item => item.id === Number(card.dataset.product));
            if (!product) return;
            track("product_click", { productId: product.id });
            openProduct(product);
        });
        card.addEventListener("keydown", event => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                const product = state.products.find(item => item.id === Number(card.dataset.product));
                if (product) openProduct(product);
            }
        });
    });
    $$("[data-add-product]").forEach(button => button.addEventListener("click", event => {
        event.stopPropagation();
        addToCart(Number(button.dataset.addProduct));
    }));
    $$("[data-share-product]").forEach(button => button.addEventListener("click", event => {
        event.stopPropagation();
        const product = state.products.find(item => item.id === Number(button.dataset.shareProduct));
        if (product) shareLink(`RetroBox · ${product.name}`, `Mira este hallazgo en RetroBox: ${product.name}`, pageUrl({ productId: product.id }));
    }));
}

function syncAddress() {
    history.replaceState(null, "", pageUrl());
}

function openProduct(product) {
    track("product_view", { productId: product.id });
    const detail = $("#product-detail");
    const images = product.images?.length ? product.images : [product.image || productImage(product)];
    detail.innerHTML = `
        <div class="product-detail-layout">
            <div class="product-detail-image">
                <img id="detail-main-image" src="${escapeHTML(images[0])}" alt="${escapeHTML(product.name)}">
                ${images.length > 1 ? `<div class="detail-thumbnails">${images.map((image, index) =>
                    `<button type="button" class="detail-thumbnail ${index === 0 ? "active" : ""}" data-detail-image="${index}" aria-label="Ver foto ${index + 1}">
                        <img src="${escapeHTML(image)}" alt=""></button>`
                ).join("")}</div>` : ""}
            </div>
            <div class="product-detail-copy">
                <p class="eyebrow">${escapeHTML(product.category)} · ${product.is_demo ? "EJEMPLO" : "PIEZA ÚNICA"}</p>
                <h2>${escapeHTML(product.name)}</h2>
                <p class="product-description">${escapeHTML(product.description)}</p>
                <div class="detail-price">${money(product.price)}</div>
                <div class="detail-meta"><span>${escapeHTML(product.condition_label)}</span><span>Segunda mano · Un solo ejemplar</span></div>
                <div class="detail-actions"><button class="button button-dark" data-detail-add="${product.id}">Añadir a mi caja</button>
                    <button class="button button-outline" id="detail-share">Compartir ↗</button></div>
            </div>
        </div>`;
    $$(".product-detail-image img", detail).forEach(escapeProductImage);
    $$("[data-detail-image]", detail).forEach(button => button.addEventListener("click", () => {
        $("#detail-main-image", detail).src = images[Number(button.dataset.detailImage)];
        $$(".detail-thumbnail", detail).forEach(thumbnail => thumbnail.classList.toggle("active", thumbnail === button));
    }));
    $("[data-detail-add]", detail).addEventListener("click", () => addToCart(product.id));
    $("#detail-share", detail).addEventListener("click", () =>
        shareLink(`RetroBox · ${product.name}`, `Mira este hallazgo en RetroBox: ${product.name}`, pageUrl({ productId: product.id })));
    $("#product-dialog").showModal();
}

function persistCart() {
    localStorage.setItem("retrobox-cart", JSON.stringify(state.cart));
    renderCart();
}

function addToCart(id) {
    const product = state.products.find(item => item.id === id);
    if (!product) return;
    if (state.cart.some(item => item.id === id)) {
        showToast("Esta pieza única ya está en tu caja.");
        openCart();
        return;
    }
    state.cart.push({ id });
    track("add_cart", { productId: id });
    persistCart();
    showToast(`${product.name} se añadió a tu caja.`);
    openCart();
}

function renderCart() {
    state.cart = state.cart.filter(item => state.products.some(product => product.id === item.id));
    const items = state.cart.map(item => state.products.find(product => product.id === item.id)).filter(Boolean);
    const total = items.reduce((sum, product) => sum + product.price, 0);
    $("#cart-count").textContent = String(items.length);
    $("#drawer-count").textContent = `(${items.length})`;
    $("#cart-total").textContent = money(total);
    $("#cart-items").innerHTML = items.length ? items.map(product => `
        <div class="cart-item"><img src="${escapeHTML(productImage(product))}" alt="">
            <div><h3>${escapeHTML(product.name)}</h3><p>${money(product.price)} · pieza única</p></div>
            <button class="remove-item" data-remove="${product.id}">Quitar</button></div>`).join("") :
        `<div class="cart-empty">Tu caja todavía está vacía.<br>Explora los hallazgos y guarda tus favoritos aquí.</div>`;
    $$("#cart-items img").forEach(escapeProductImage);
    $$("[data-remove]").forEach(button => button.addEventListener("click", () => {
        state.cart = state.cart.filter(item => item.id !== Number(button.dataset.remove));
        persistCart();
    }));
    $("#checkout-button").disabled = items.length === 0;
    $("#checkout-button").style.opacity = items.length ? "1" : ".5";
}

function openCart() {
    $("#overlay").hidden = false;
    requestAnimationFrame(() => $("#cart-drawer").classList.add("open"));
    $("#cart-drawer").setAttribute("aria-hidden", "false");
}

function closeCart() {
    $("#cart-drawer").classList.remove("open");
    $("#cart-drawer").setAttribute("aria-hidden", "true");
    setTimeout(() => {
        if (!$("#cart-drawer").classList.contains("open")) $("#overlay").hidden = true;
    }, 300);
}

function checkout() {
    const items = state.cart.map(item => state.products.find(product => product.id === item.id)).filter(Boolean);
    if (!items.length) return;
    const total = items.reduce((sum, product) => sum + product.price, 0);
    const lines = items.map(product => `• ${product.name} — ${money(product.price)}`).join("\n");
    const message = `¡Hola, RetroBox! Quiero consultar por estos hallazgos:\n\n${lines}\n\nTotal estimado: ${money(total)}\n¿Me confirman disponibilidad y opciones de entrega?`;
    track("checkout");
    window.open(`https://wa.me/${PHONE}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
}

function bindStoreControls() {
    let searchTimer;
    let resizeTimer;
    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            const pageSize = getProductsPerPage();
            if (pageSize === lastProductsPerPage) return;
            if (state.visibleProductCount === lastProductsPerPage) {
                state.visibleProductCount = pageSize;
            }
            render();
        }, 150);
    });
    $("#search-form").addEventListener("submit", event => {
        event.preventDefault();
        clearTimeout(searchTimer);
        state.query = $("#search-input").value.trim();
        resetProductPagination();
        recordSearch(state.query);
        syncAddress();
        render();
        $("#catalogo").scrollIntoView({ behavior: "smooth" });
    });
    $("#search-input").addEventListener("input", () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            state.query = $("#search-input").value.trim();
            resetProductPagination();
            recordSearch(state.query);
            syncAddress();
            render();
        }, 700);
    });
    $("#condition-filter").addEventListener("change", event => {
        state.condition = event.target.value;
        resetProductPagination();
        render();
    });
    $("#sort-filter").addEventListener("change", event => {
        state.sort = event.target.value;
        resetProductPagination();
        render();
    });
    $("#share-shop").addEventListener("click", () =>
        shareLink("RetroBox — Objetos con historia", "Encuentra juguetes, coleccionables y objetos vintage en RetroBox.", pageUrl()));
    $("#share-footer").addEventListener("click", () =>
        shareLink("RetroBox — Objetos con historia", "Encuentra juguetes, coleccionables y objetos vintage en RetroBox.", pageUrl()));
    $("#open-cart").addEventListener("click", openCart);
    $("#overlay").addEventListener("click", closeCart);
    $$("[data-close]").forEach(button => button.addEventListener("click", () => {
        $("#product-dialog").close();
        closeCart();
    }));
    $("#clear-cart").addEventListener("click", () => {
        state.cart = [];
        persistCart();
    });
    $("#checkout-button").addEventListener("click", checkout);
    $("#year").textContent = String(new Date().getFullYear());
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && $("#cart-drawer").classList.contains("open")) closeCart();
    });
}

async function init() {
    bindStoreControls();
    try {
        const data = await request("bootstrap");
        state.products = data.products;
        state.sections = data.sections || [];
    } catch (error) {
        $("#product-grid").innerHTML = `<div class="empty-state"><strong>No se pudo cargar la tienda.</strong>${escapeHTML(error.message)}</div>`;
        console.error("No se pudo cargar el catálogo de RetroBox.", error);
        return;
    }

    const params = new URLSearchParams(location.search);
    state.query = params.get("q") || "";
    state.category = params.get("section") || "";
    $("#search-input").value = state.query;
    track("page_view");
    render();
    renderCart();

    const sharedProduct = Number(params.get("product"));
    if (sharedProduct) {
        const product = state.products.find(item => item.id === sharedProduct);
        if (product) openProduct(product);
    }
}

init();
