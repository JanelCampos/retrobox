const API = "../?api=";
const state = {
    csrf: "",
    configured: true,
    authenticated: false,
    role: "staff",
    username: "",
    userId: 0,
    tab: "metrics",
    products: [],
    sections: [],
    gallery: [],
    pages: { searches: 0, popularProducts: 0, products: 0, sections: 0 }
};

const ADMIN_PAGE_SIZE = 8;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const money = value => new Intl.NumberFormat("es-PE", {
    style: "currency", currency: "PEN", minimumFractionDigits: 2
}).format(Number(value) || 0);
const imageUrl = path => !path ? "../assets/retrobox-logo.png" :
    /^(https?:|blob:)/i.test(path) ? path : `../${path}`;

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

function showError(target, error) {
    let message = $(".admin-error", target);
    if (!message) {
        message = document.createElement("p");
        message.className = "admin-error";
        target.prepend(message);
    }
    message.textContent = error.message || String(error);
}

function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("visible");
    clearTimeout(showToast.timeout);
    showToast.timeout = setTimeout(() => toast.classList.remove("visible"), 2800);
}

async function initialize() {
    try {
        const info = await request("bootstrap");
        state.csrf = info.csrf;
        state.configured = info.configured;
        state.authenticated = info.authenticated;
        state.role = info.user?.role || "staff";
        state.username = info.user?.username || "";
        state.userId = info.user?.id || 0;
        if (state.authenticated) await renderDashboard();
        else renderLogin();
    } catch (error) {
        showError($("#admin-content"), error);
    }
}

function renderLogin() {
    const setup = !state.configured;
    const content = $("#admin-content");
    content.innerHTML = `<section class="admin-content admin-login-card">
        <p class="eyebrow">RETROBOX · ${setup ? "PRIMER ACCESO" : "INGRESO SEGURO"}</p>
        <h2>${setup ? "Crea la cuenta administradora" : "Bienvenido de vuelta"}</h2>
        <p class="admin-intro">${setup
            ? "La primera cuenta creada será la administradora principal. Desde allí podrás crear cuentas para tus colaboradores."
            : "Ingresa con tu usuario y contraseña para gestionar la tienda."}</p>
        <form class="admin-form" id="admin-login-form">
            <label>Usuario<input name="username" required minlength="3" maxlength="40" autocomplete="username"></label>
            <label>Contraseña<input name="password" type="password" required minlength="${setup ? 10 : 1}" autocomplete="${setup ? "new-password" : "current-password"}"></label>
            <button class="button button-dark" type="submit">${setup ? "Crear cuenta administradora" : "Ingresar"} <span>↗</span></button>
        </form></section>`;
    $("#admin-login-form").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const button = $("button[type=submit]", form);
        button.disabled = true;
        try {
            const result = await request(setup ? "setup" : "login", {
                method: "POST",
                body: Object.fromEntries(new FormData(form)),
                csrf: true
            });
            state.csrf = result.csrf;
            state.configured = true;
            state.authenticated = true;
            state.username = result.username || "";
            state.role = result.role || (setup ? "admin" : "staff");
            state.userId = result.id || 0;
            await renderDashboard();
        } catch (error) {
            showError(form, error);
            button.disabled = false;
        }
    });
}

async function renderDashboard(tab = state.tab) {
    state.tab = tab;
    const content = $("#admin-content");
    try {
        const [productData, sectionData] = await Promise.all([
            request("admin-products"),
            request("admin-sections")
        ]);
        state.products = productData.products;
        state.sections = sectionData.sections;
        const allowedTabs = ["metrics", "products", ...(state.role === "admin" ? ["sections", "users"] : [])];
        if (!allowedTabs.includes(tab)) tab = "products";
        content.innerHTML = `<section class="admin-content" data-user-id="${state.userId}">
            <div class="admin-top">
                <div><p class="eyebrow">PANEL PRIVADO · ${escapeHTML(state.username)}</p><h2>Tu tienda, en tus manos.</h2></div>
                <div class="admin-top-actions"><a href="../">↗ Ver tienda</a><button id="admin-logout">Cerrar sesión</button></div>
            </div>
            <nav class="admin-tabs" aria-label="Secciones de administración">
                <button data-tab="metrics" class="${tab === "metrics" ? "active" : ""}">Métricas</button>
                <button data-tab="products" class="${tab === "products" ? "active" : ""}">Publicaciones (${state.products.filter(product => product.status === "active").length})</button>
                ${state.role === "admin" ? `<button data-tab="sections" class="${tab === "sections" ? "active" : ""}">Secciones (${state.sections.length})</button>` : ""}
                ${state.role === "admin" ? `<button data-tab="users" class="${tab === "users" ? "active" : ""}">Usuarios</button>` : ""}
            </nav>
            <div id="admin-panel"></div>
        </section>`;
        $("#admin-logout").addEventListener("click", logout);
        $$("[data-tab]").forEach(button => button.addEventListener("click", () => renderDashboard(button.dataset.tab)));
        if (tab === "metrics") {
            renderMetrics(await request("metrics"));
        } else if (tab === "users" && state.role === "admin") {
            await renderUsers();
        } else if (tab === "sections" && state.role === "admin") {
            await renderSections();
        } else {
            renderProducts();
        }
    } catch (error) {
        showError(content, error);
    }
}

function renderMetrics(metrics) {
    const totals = metrics.totals || {};
    $("#admin-panel").innerHTML = `
        <p class="admin-intro">Actividad registrada de los últimos 30 días.</p>
        <div class="metric-grid">
            <div class="metric-card"><span>Vistas</span><strong>${totals.views || 0}</strong></div>
            <div class="metric-card"><span>Clics en productos</span><strong>${totals.clicks || 0}</strong></div>
            <div class="metric-card"><span>Búsquedas</span><strong>${totals.searches || 0}</strong></div>
            <div class="metric-card"><span>Consultas de compra</span><strong>${totals.checkouts || 0}</strong></div>
        </div>
        <h3 class="admin-subtitle">Búsquedas populares</h3>
        ${renderPagedList(metrics.popularSearches, "searches", "Búsquedas populares", row =>
            `<div class="admin-product-row"><span aria-hidden="true">⌕</span><div><strong>${escapeHTML(row.term)}</strong></div><small>${row.total} búsquedas</small></div>`,
            "Aún no hay búsquedas registradas.")}
        <h3 class="admin-subtitle">Artículos más visitados</h3>
        ${renderPagedList(metrics.popularProducts, "popularProducts", "Artículos más visitados", row =>
            `<div class="admin-product-row"><span aria-hidden="true">✦</span><div><strong>${escapeHTML(row.name)}</strong></div><small>${row.total} interacciones</small></div>`,
            "Aún no hay interacciones con artículos.")}`;
    bindPagination(() => renderMetrics(metrics));
}

function renderProducts() {
    const activeExamples = state.products.filter(product => product.is_demo && product.status === "active").length;
    $("#admin-panel").innerHTML = `
        ${activeExamples ? `<div class="admin-notice">El catálogo contiene ${activeExamples} publicaciones de ejemplo. Edítalas con tus productos reales o quítalas antes de compartir la tienda.</div>` : ""}
        ${state.sections.length ? `<button class="button button-dark" id="new-product">+ Publicar un artículo</button>` :
            `<div class="admin-notice">Primero crea una sección para poder publicar artículos.</div>`}
        ${renderPagedList(state.products, "products", "Publicaciones", product => `
            <div class="admin-product-row"><img src="${escapeHTML(imageUrl(product.image))}" alt="">
                <div><strong>${escapeHTML(product.name)} ${product.is_demo ? "· ejemplo" : ""}</strong><small>${money(product.price)} · ${escapeHTML(product.category)} · ${statusLabel(product.status)}</small></div>
                <div class="admin-row-actions"><button data-edit="${product.id}">Editar</button>
                    ${product.status !== "hidden" ? `<button data-hide="${product.id}">Quitar</button>` : ""}</div></div>`,
            "Todavía no tienes artículos. Publica tu primer hallazgo.", "admin-products-list")}`;
    bindPagination(renderProducts);
    $$("#admin-panel .admin-product-row img").forEach(setImageFallback);
    $("#new-product")?.addEventListener("click", () => renderProductForm());
    $$("[data-edit]").forEach(button => button.addEventListener("click", () => {
        const product = state.products.find(item => item.id === Number(button.dataset.edit));
        if (product) renderProductForm(product);
    }));
    $$("[data-hide]").forEach(button => button.addEventListener("click", async () => {
        const product = state.products.find(item => item.id === Number(button.dataset.hide));
        if (!product || !window.confirm(`¿Quitar “${product.name}” de la tienda?`)) return;
        try {
            await request("product", {
                method: "DELETE", query: `&id=${product.id}`, csrf: true
            });
            await renderDashboard("products");
            showToast("Artículo quitado de la tienda.");
        } catch (error) {
            showError($("#admin-panel"), error);
        }
    }));
}

function statusLabel(status) {
    return ({ active: "Publicado", sold: "Vendido", hidden: "Fuera de la tienda" })[status] || status;
}

function renderPagedList(items, key, label, renderItem, emptyMessage, listClass = "") {
    const pageCount = Math.ceil(items.length / ADMIN_PAGE_SIZE);
    const page = Math.max(0, Math.min(state.pages[key], Math.max(0, pageCount - 1)));
    state.pages[key] = page;
    const start = page * ADMIN_PAGE_SIZE;
    const list = items.length
        ? items.slice(start, start + ADMIN_PAGE_SIZE).map(renderItem).join("")
        : `<p class="admin-empty">${emptyMessage}</p>`;
    const pagination = pageCount > 1 ? `
        <nav class="admin-pagination" aria-label="Paginación: ${escapeHTML(label)}">
            <button type="button" data-page-list="${key}" data-page-index="${page - 1}" ${page === 0 ? "disabled" : ""}>Anterior</button>
            <span>Página ${page + 1} de ${pageCount} · ${items.length} en total</span>
            <button type="button" data-page-list="${key}" data-page-index="${page + 1}" ${page === pageCount - 1 ? "disabled" : ""}>Siguiente</button>
        </nav>` : "";
    return `<div class="admin-list ${listClass}">${list}</div>${pagination}`;
}

function bindPagination(render) {
    $$("[data-page-list]").forEach(button => button.addEventListener("click", () => {
        state.pages[button.dataset.pageList] = Number(button.dataset.pageIndex);
        render();
    }));
}

function renderImageOrder() {
    const preview = $("#image-preview");
    const message = $("#image-count");
    if (!preview || !message) return;
    message.textContent = `${state.gallery.length}/4 fotos · la primera será la portada`;
    preview.innerHTML = state.gallery.map((item, index) => `
        <article class="image-order-item" draggable="true" data-image-index="${index}">
            <img src="${escapeHTML(item.src)}" alt="">
            <div class="image-order-info"><strong>${index === 0 ? "Portada" : `Foto ${index + 1}`}</strong><small>${item.type === "file" ? escapeHTML(item.file.name) : "Foto guardada"}</small></div>
            <div class="image-order-actions">
                <button type="button" data-move-image="${index}" data-direction="-1" aria-label="Mover foto hacia arriba" ${index === 0 ? "disabled" : ""}>↑</button>
                <button type="button" data-move-image="${index}" data-direction="1" aria-label="Mover foto hacia abajo" ${index === state.gallery.length - 1 ? "disabled" : ""}>↓</button>
                <button type="button" data-remove-image="${index}" aria-label="Quitar foto">×</button>
            </div>
        </article>`).join("");
    $$("[data-move-image]", preview).forEach(button => button.addEventListener("click", () => {
        const from = Number(button.dataset.moveImage);
        const to = from + Number(button.dataset.direction);
        if (to < 0 || to >= state.gallery.length) return;
        [state.gallery[from], state.gallery[to]] = [state.gallery[to], state.gallery[from]];
        renderImageOrder();
    }));
    $$("[data-remove-image]", preview).forEach(button => button.addEventListener("click", () => {
        const [removed] = state.gallery.splice(Number(button.dataset.removeImage), 1);
        if (removed.type === "file") URL.revokeObjectURL(removed.src);
        renderImageOrder();
    }));
    $$(".image-order-item", preview).forEach(card => {
        card.addEventListener("dragstart", event => {
            event.dataTransfer.setData("text/plain", card.dataset.imageIndex);
            event.dataTransfer.effectAllowed = "move";
        });
        card.addEventListener("dragover", event => event.preventDefault());
        card.addEventListener("drop", event => {
            event.preventDefault();
            const from = Number(event.dataTransfer.getData("text/plain"));
            const to = Number(card.dataset.imageIndex);
            if (from === to || from < 0 || to < 0) return;
            const [moved] = state.gallery.splice(from, 1);
            state.gallery.splice(to, 0, moved);
            renderImageOrder();
        });
    });
}

function renderProductForm(product = null) {
    const editing = Boolean(product);
    state.gallery.forEach(item => {
        if (item.type === "file") URL.revokeObjectURL(item.src);
    });
    state.gallery = editing
        ? (product.images?.length ? product.images : product.image ? [product.image] : [])
            .map(path => ({ type: "existing", path, src: imageUrl(path) }))
        : [];
    const sectionOptions = state.sections.map(section => section.name);
    const selectedSection = product?.category || sectionOptions[0] || "";
    $("#admin-panel").innerHTML = `
        <h3 class="admin-subtitle">${editing ? "Editar publicación" : "Nuevo artículo"}</h3>
        <form class="admin-form" id="product-form" enctype="multipart/form-data">
            <input name="id" type="hidden" value="${editing ? product.id : ""}">
            <div class="product-form-grid">
                <label class="wide">Nombre del artículo<input name="name" required maxlength="100" value="${escapeHTML(product?.name || "")}"></label>
                <label>Precio (S/)<input name="price" type="number" min="0.01" step="0.01" required value="${editing ? product.price : ""}"></label>
                <label>Estado de conservación<select name="condition" required>${["Como nuevo", "Muy buen estado", "Buen estado", "Detalles de uso"].map(condition =>
                    `<option ${product?.condition_label === condition ? "selected" : ""}>${condition}</option>`).join("")}</select></label>
                <label>Sección<select name="category" required ${sectionOptions.length ? "" : "disabled"}>
                    ${sectionOptions.length ? sectionOptions.map(section =>
                        `<option value="${escapeHTML(section)}" ${selectedSection === section ? "selected" : ""}>${escapeHTML(section)}</option>`
                    ).join("") : `<option value="">Crea primero una sección</option>`}
                </select></label>
                <label>Visibilidad<select name="status"><option value="active" ${product?.status === "active" || !product ? "selected" : ""}>Publicado</option>
                    <option value="sold" ${product?.status === "sold" ? "selected" : ""}>Vendido (no disponible)</option>
                    <option value="hidden" ${product?.status === "hidden" ? "selected" : ""}>Fuera de la tienda</option></select></label>
                <label class="wide">Descripción<textarea name="description" required maxlength="1200" placeholder="Cuenta qué hace especial a esta pieza...">${escapeHTML(product?.description || "")}</textarea></label>
                <div class="wide image-manager">
                    <label for="product-images">Fotos del artículo (hasta 4, JPG/PNG/WebP; máximo 5 MB cada una)</label>
                    <input id="product-images" type="file" accept="image/jpeg,image/png,image/webp" multiple>
                    <small id="image-count"></small>
                    <div class="image-order-list" id="image-preview"></div>
                    <p class="image-help">Arrastra las fotos para ordenarlas o usa ↑ y ↓. La primera aparece como portada.</p>
                </div>
            </div>
            <div class="form-actions"><button class="button button-dark" type="submit">${editing ? "Guardar cambios" : "Publicar artículo"}</button>
                <button type="button" class="button button-outline" id="cancel-product">Cancelar</button></div>
        </form>`;
    renderImageOrder();
    $("#product-images").addEventListener("change", event => {
        const files = [...event.currentTarget.files];
        if (state.gallery.length + files.length > 4) {
            showError($("#product-form"), new Error("Puedes tener hasta 4 fotos por artículo."));
            event.currentTarget.value = "";
            return;
        }
        files.forEach(file => state.gallery.push({
            type: "file", file, src: URL.createObjectURL(file)
        }));
        event.currentTarget.value = "";
        renderImageOrder();
    });
    $("#cancel-product").addEventListener("click", () => renderDashboard("products"));
    $("#product-form").addEventListener("submit", async event => {
        event.preventDefault();
        if (!state.gallery.length) {
            showError(event.currentTarget, new Error("Añade al menos una foto del artículo."));
            return;
        }
        const form = event.currentTarget;
        const submit = $("button[type=submit]", form);
        submit.disabled = true;
        try {
            const body = new FormData(form);
            const newImages = state.gallery.filter(item => item.type === "file");
            newImages.forEach(item => body.append("images[]", item.file, item.file.name));
            const fileIndex = new Map(newImages.map((item, index) => [item, index]));
            body.append("image_order", JSON.stringify(state.gallery.map(item =>
                item.type === "existing" ? { existing: item.path } : { new: fileIndex.get(item) }
            )));
            await request("product", { method: "POST", body, csrf: true });
            state.gallery.filter(item => item.type === "file").forEach(item => URL.revokeObjectURL(item.src));
            await renderDashboard("products");
            showToast(editing ? "Cambios guardados." : "Tu artículo ya está publicado.");
        } catch (error) {
            showError(form, error);
            submit.disabled = false;
        }
    });
}

async function renderSections() {
    const data = await request("admin-sections");
    state.sections = data.sections;
    renderSectionList();
}

function renderSectionList() {
    $("#admin-panel").innerHTML = `
        <p class="admin-intro">Organiza el catálogo por familias de artículos. Los cambios de nombre también actualizan las publicaciones existentes.</p>
        <button class="button button-dark" id="new-section">+ Crear sección</button>
        ${renderPagedList(state.sections, "sections", "Secciones", section => `
            <div class="admin-product-row section-row">
                <span class="section-mark" aria-hidden="true">◇</span>
                <div><strong>${escapeHTML(section.name)}</strong>
                    <small>${section.article_count} ${section.article_count === 1 ? "artículo" : "artículos"} ·
                        ${section.active_count} ${section.active_count === 1 ? "publicado" : "publicados"}</small></div>
                <div class="admin-row-actions"><button data-edit-section="${section.id}">Editar</button>
                    ${section.article_count === 0 ? `<button data-delete-section="${section.id}">Eliminar</button>` : ""}</div>
            </div>`,
            "Aún no hay secciones. Crea una para organizar tus productos.", "section-list")}`;
    bindPagination(renderSectionList);
    $("#new-section").addEventListener("click", () => renderSectionForm());
    $$("[data-edit-section]").forEach(button => button.addEventListener("click", () => {
        const section = state.sections.find(item => item.id === Number(button.dataset.editSection));
        if (section) renderSectionForm(section);
    }));
    $$("[data-delete-section]").forEach(button => button.addEventListener("click", async () => {
        const section = state.sections.find(item => item.id === Number(button.dataset.deleteSection));
        if (!section || !window.confirm(`¿Eliminar la sección “${section.name}”?`)) return;
        try {
            await request("section", {
                method: "DELETE", query: `&id=${section.id}`, csrf: true
            });
            await renderDashboard("sections");
            showToast("Sección eliminada.");
        } catch (error) {
            showError($("#admin-panel"), error);
        }
    }));
}

function renderSectionForm(section = null) {
    const editing = Boolean(section);
    $("#admin-panel").innerHTML = `
        <h3 class="admin-subtitle">${editing ? "Editar sección" : "Nueva sección"}</h3>
        <form class="admin-form section-form" id="section-form">
            <label>Nombre de la sección<input name="name" required maxlength="60" value="${escapeHTML(section?.name || "")}" placeholder="Ej. Figuras de colección"></label>
            <div class="form-actions"><button class="button button-dark" type="submit">${editing ? "Guardar cambios" : "Crear sección"}</button>
                <button class="button button-outline" id="cancel-section" type="button">Cancelar</button></div>
        </form>`;
    $("#cancel-section").addEventListener("click", () => renderDashboard("sections"));
    $("#section-form").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const submit = $("button[type=submit]", form);
        submit.disabled = true;
        try {
            await request("section", {
                method: "POST",
                body: { id: section?.id || "", name: new FormData(form).get("name") },
                csrf: true
            });
            await renderDashboard("sections");
            showToast(editing ? "Sección actualizada." : "Sección creada.");
        } catch (error) {
            showError(form, error);
            submit.disabled = false;
        }
    });
}

async function renderUsers() {
    const data = await request("users");
    $("#admin-panel").innerHTML = `
        <p class="admin-intro">Crea accesos para quienes te ayudan con el catálogo. Las cuentas colaboradoras pueden gestionar publicaciones y métricas, pero no administrar otros usuarios.</p>
        <h3 class="admin-subtitle">Añadir colaborador</h3>
        <form class="admin-form user-create-form" id="user-create-form">
            <label>Usuario<input name="username" required minlength="3" maxlength="40" autocomplete="off"></label>
            <label>Contraseña temporal<input name="password" type="password" required minlength="10" autocomplete="new-password"></label>
            <button class="button button-dark" type="submit">Crear cuenta</button>
        </form>
        <h3 class="admin-subtitle">Cuentas de la tienda</h3>
        <div class="admin-list">${data.users.map(user => `
            <div class="admin-product-row user-row">
                <span class="user-avatar">${user.role === "admin" ? "★" : "●"}</span>
                <div><strong>${escapeHTML(user.username)} ${user.id === state.userId ? "· tú" : ""}</strong>
                    <small>${user.role === "admin" ? "Administrador principal" : "Colaborador"} · ${user.active ? "Activa" : "Desactivada"}</small></div>
                ${user.role === "staff" ? `<button class="user-status-button" data-user-status-id="${user.id}" data-active="${user.active ? "1" : "0"}">${user.active ? "Desactivar" : "Activar"}</button>` : ""}
            </div>`).join("")}</div>`;
    $("#user-create-form").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const button = $("button[type=submit]", form);
        button.disabled = true;
        try {
            await request("users", {
                method: "POST",
                body: Object.fromEntries(new FormData(form)),
                csrf: true
            });
            await renderUsers();
            showToast("Cuenta de colaborador creada.");
        } catch (error) {
            showError(form, error);
        } finally {
            button.disabled = false;
        }
    });
    $$("[data-user-status-id]").forEach(button => button.addEventListener("click", async () => {
        const active = button.dataset.active !== "1";
        try {
            await request("user-status", {
                method: "POST",
                body: { id: Number(button.dataset.userStatusId), active },
                csrf: true
            });
            await renderUsers();
            showToast(active ? "Cuenta activada." : "Cuenta desactivada.");
        } catch (error) {
            showError($("#admin-panel"), error);
        }
    }));
}

async function logout() {
    try {
        const result = await request("logout", { method: "POST", body: {}, csrf: true });
        state.csrf = result.csrf;
        state.authenticated = false;
        state.username = "";
        state.role = "staff";
        renderLogin();
    } catch (error) {
        showError($("#admin-content"), error);
    }
}

function setImageFallback(image) {
    image.addEventListener("error", () => {
        image.src = "../assets/retrobox-logo.png";
    }, { once: true });
}

initialize();
