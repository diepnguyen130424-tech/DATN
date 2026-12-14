/* eslint-disable react-hooks/set-state-in-effect */
import { useEffect, useMemo, useState } from "react";
import "./AdminProducts.css";

const API = "http://localhost:8080/api";
const API_ORIGIN = "http://localhost:8080";

// Ảnh dự phòng tồn tại thật trong frontend/public/images/products.
const ANH_DU_PHONG = "/images/products/01_Nike_trang.jpg";

function anhUrl(path) {
    if (!path) return "";
    const value = String(path).trim();

    if (/^(https?:|data:|blob:)/i.test(value)) return value;

    // Ảnh nằm trong frontend/public được truy cập trực tiếp từ gốc frontend.
    if (value.startsWith("/images/")) return value;

    // Ảnh do backend upload, ví dụ: /uploads/san-pham/abc.jpg.
    return `${API_ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;
}

function laMauDuocPhep(value) {
    const normalized = normalizeImageText(value);
    return ["den", "black", "trang", "white"].includes(normalized);
}

function normalizeImageText(value) {
    return String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "d")
        .toLowerCase()
        .trim();
}

/**
 * Chọn ảnh local theo đúng 8 tên file đang có trong
 * frontend/public/images/products của DATN(1).zip.
 *
 * Quy tắc:
 * - Nhận diện thương hiệu từ quan hệ thuongHieu hoặc tên sản phẩm.
 * - Nhận diện màu từ biến thể đang hoạt động.
 * - Ảnh đã lưu trong DB (hinhAnh) luôn được ưu tiên; ảnh local chỉ là dự phòng.
 * - Cuối cùng mới dùng ảnh dự phòng local.
 */
function layAnhSanPhamAdmin(product) {
    if (!product) return ANH_DU_PHONG;

    const brand = normalizeImageText(
        product?.thuongHieu?.tenThuongHieu ||
        product?.tenThuongHieu ||
        product?.brand ||
        ""
    );
    const productName = normalizeImageText(
        product?.tenSanPham || product?.ten || ""
    );

    const variants = Array.isArray(product?.chiTiets) ? product.chiTiets : [];
    const activeVariant =
        variants.find((item) => {
            const colorStatus = String(item?.mauSac?.trangThai || "HOAT_DONG").toUpperCase();
            const sizeStatus = String(item?.kichCo?.trangThai || "HOAT_DONG").toUpperCase();
            return (
                ["HOAT_DONG", "ACTIVE"].includes(colorStatus) &&
                ["HOAT_DONG", "ACTIVE"].includes(sizeStatus)
            );
        }) ||
        variants.find((item) => item?.mauSac?.tenMau) ||
        variants[0] ||
        null;

    // ƯU TIÊN ẢNH ĐÃ UPLOAD/LƯU TRONG DB. Chỉ khi sản phẩm chưa có ảnh mới dùng ảnh local theo thương hiệu + màu.
    const variantImage =
        activeVariant?.hinhAnh ||
        activeVariant?.anh ||
        activeVariant?.urlAnh ||
        activeVariant?.hinhAnhSanPham;

    const productImage =
        product?.hinhAnh ||
        product?.anh ||
        product?.urlAnh ||
        product?.hinhAnhSanPham;

    if (productImage && String(productImage).trim()) return anhUrl(productImage);
    if (variantImage && String(variantImage).trim()) return anhUrl(variantImage);

    const colorName = normalizeImageText(
        activeVariant?.mauSac?.tenMau ||
        product?.mauSac?.tenMau ||
        product?.tenMau ||
        ""
    );

    const isBlack = colorName.includes("den") || colorName.includes("black");
    const isWhite = colorName.includes("trang") || colorName.includes("white");

    let brandKey = "";
    if (brand.includes("nike") || productName.includes("nike")) {
        brandKey = "nike";
    } else if (brand.includes("puma") || productName.includes("puma")) {
        brandKey = "puma";
    } else if (
        brand.includes("adidas") ||
        brand === "post" ||
        productName.includes("adidas")
    ) {
        brandKey = "adidas";
    } else if (brand.includes("converse") || productName.includes("converse")) {
        brandKey = "converse";
    }

    // Khớp chính xác với 8 ảnh có trong ZIP mới nhất.
    const localImages = {
        nike: {
            trang: "/images/products/01_Nike_trang.jpg",
            den: "/images/products/02_Nike_den.jpg",
        },
        puma: {
            trang: "/images/products/03_Puma_trang.jpg",
            den: "/images/products/04_Puma_den.jpg",
        },
        adidas: {
            trang: "/images/products/05_Adidas_trang.jpg",
            den: "/images/products/06_Adidas_den.jpg",
        },
        converse: {
            trang: "/images/products/07_Converse_trang.jpg",
            den: "/images/products/08_Converse_den.jpg",
        },
    };

    if (brandKey && isBlack && localImages[brandKey]?.den) {
        return localImages[brandKey].den;
    }

    if (brandKey && isWhite && localImages[brandKey]?.trang) {
        return localImages[brandKey].trang;
    }

    // Có thương hiệu nhưng chưa xác định màu: ưu tiên ảnh trắng tương ứng.
    if (brandKey && localImages[brandKey]?.trang) {
        return localImages[brandKey].trang;
    }

    return ANH_DU_PHONG;
}
const CACHE_KEY = "fshop_admin_products_cache_v1";
function readProductsCache() { try { const raw = sessionStorage.getItem(CACHE_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; } }
function writeProductsCache(data) {
    try {
        sessionStorage.setItem(CACHE_KEY, JSON.stringify(data));
    } catch {
        // Bỏ qua khi trình duyệt chặn sessionStorage.
    }
}

const emptyForm = {
    maSanPham: "",
    tenSanPham: "",
    danhMucId: "",
    thuongHieuId: "",
    chatLieu: "",
    kieuDang: "",
    xuatXu: "",
    moTa: "",
    hinhAnh: "",
    trangThai: "HOAT_DONG",
};

// Danh sách gợi ý cho ô Chất liệu và Kiểu dáng. Muốn thêm lựa chọn thì bổ sung vào đây.
const CHAT_LIEU_MAC_DINH = ["Mesh", "Da thật", "Da tổng hợp", "Da lộn"];
const KIEU_DANG_MAC_DINH = ["Sneaker", "Chạy bộ", "Bóng rổ", "Cổ thấp", "Cổ cao"];

// Gộp danh sách mặc định với các giá trị đã có trong sản phẩm, bỏ trùng (không phân biệt hoa/thường).
function gopLuaChon(macDinh, daCo, dangChon) {
    const map = new Map();
    [...macDinh, ...daCo].forEach((item) => {
        const value = String(item || "").trim();
        if (value && !map.has(value.toLowerCase())) map.set(value.toLowerCase(), value);
    });
    // Giữ nguyên giá trị đang chọn để khi sửa sản phẩm không bị mất dữ liệu cũ.
    if (dangChon) map.set(String(dangChon).trim().toLowerCase(), dangChon);
    return [...map.values()];
}

function AdminProducts() {
    const cachedData = readProductsCache();
    const [products, setProducts] = useState(cachedData?.products || []);
    const [stockByProductId, setStockByProductId] = useState(cachedData?.stockByProductId || {});
    const [categories, setCategories] = useState(cachedData?.categories || []);
    const [brands, setBrands] = useState(cachedData?.brands || []);
    const [sizes, setSizes] = useState(cachedData?.sizes || []);
    const [colors, setColors] = useState(cachedData?.colors || []);
    const [warehouses, setWarehouses] = useState(cachedData?.warehouses || []);
    const [variantDrafts, setVariantDrafts] = useState([]);
    const [quickPrice, setQuickPrice] = useState("");
    const [quickQuantity, setQuickQuantity] = useState("");

    const [keyword, setKeyword] = useState("");
    const [categoryFilter, setCategoryFilter] = useState("");
    const [brandFilter, setBrandFilter] = useState("");
    const [statusFilter, setStatusFilter] = useState("");

    const [loading, setLoading] = useState(!cachedData);
    const [error, setError] = useState("");

    const [showModal, setShowModal] = useState(false);
    const [showDetail, setShowDetail] = useState(false);
    const [selectedProduct, setSelectedProduct] = useState(null);
    const [editingId, setEditingId] = useState(null);
    const [form, setForm] = useState(emptyForm);
    const [saving, setSaving] = useState(false);
    const [imageUploading, setImageUploading] = useState(false);
    const [deletingIds, setDeletingIds] = useState([]);

    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 5;


    const loadData = async () => {
        try {
            if (!readProductsCache()) setLoading(true);
            setError("");

            const [productRes, categoryRes, brandRes, sizeRes, colorRes, warehouseRes] = await Promise.all([
                fetch(`${API}/san-pham/kem-bien-the`),
                fetch(`${API}/danh-muc`),
                fetch(`${API}/thuong-hieu`),
                fetch(`${API}/kich-co`).catch(() => null),
                fetch(`${API}/mau-sac`).catch(() => null),
                fetch(`${API}/kho/danh-sach`).catch(() => null),
            ]);

            if (!productRes.ok) {
                throw new Error("Không thể tải danh sách sản phẩm");
            }

            const productData = await productRes.json();
            const categoryData = categoryRes.ok
                ? await categoryRes.json()
                : [];
            const brandData = brandRes.ok
                ? await brandRes.json()
                : [];
            const sizeData = sizeRes?.ok ? await sizeRes.json().catch(() => []) : [];
            const colorData = colorRes?.ok ? await colorRes.json().catch(() => []) : [];
            const warehouseData = warehouseRes?.ok ? await warehouseRes.json().catch(() => []) : [];

            setSizes(Array.isArray(sizeData) ? sizeData : []);
            setColors(Array.isArray(colorData) ? colorData : []);
            setWarehouses(Array.isArray(warehouseData) ? warehouseData : []);

            const productList = Array.isArray(productData) ? productData : [];
            setCategories(Array.isArray(categoryData) ? categoryData : []);
            setBrands(Array.isArray(brandData) ? brandData : []);

            // API kem-bien-the đã trả sẵn chiTiets, tránh gọi thêm N request cho từng sản phẩm.
            const productsWithVariants = productList.map((product) => ({
                ...product,
                chiTiets: Array.isArray(product.chiTiets) ? product.chiTiets : [],
            }));
            const stockMap = Object.fromEntries(productsWithVariants.map((product) => [
                product.id,
                product.chiTiets.reduce(
                    (sum, variant) => sum + Math.max(0, Number(variant.soLuongTon) || 0),
                    0
                ),
            ]));
            setProducts(productsWithVariants);
            setStockByProductId(stockMap);
            writeProductsCache({ products: productsWithVariants, categories: Array.isArray(categoryData) ? categoryData : [], brands: Array.isArray(brandData) ? brandData : [], sizes: Array.isArray(sizeData) ? sizeData : [], colors: Array.isArray(colorData) ? colorData : [], warehouses: Array.isArray(warehouseData) ? warehouseData : [], stockByProductId: stockMap });
        } catch (err) {
            setError(err.message || "Có lỗi xảy ra");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadData();
    }, []);


    const filteredProducts = useMemo(() => {
        return products
            .filter((product) => {
                // Sản phẩm đã xóa chỉ được ẩn khỏi danh sách quản lý,
                // không xóa bản ghi để giữ nguyên lịch sử hóa đơn/kho.
                if (product.trangThai === "DA_XOA") return false;

                const text = keyword.trim().toLowerCase();

                const matchKeyword =
                    !text ||
                    product.tenSanPham?.toLowerCase().includes(text) ||
                    product.maSanPham?.toLowerCase().includes(text);

                const matchCategory =
                    !categoryFilter ||
                    String(product.danhMuc?.id) === String(categoryFilter);

                const matchBrand =
                    !brandFilter ||
                    String(product.thuongHieu?.id) === String(brandFilter);

                const matchStatus =
                    !statusFilter ||
                    product.trangThai === statusFilter;

                return (
                    matchKeyword &&
                    matchCategory &&
                    matchBrand &&
                    matchStatus
                );
            })
            // Sản phẩm có ID lớn hơn thường được tạo sau, hiển thị trước.
            .sort((a, b) => Number(b.id || 0) - Number(a.id || 0));
    }, [
        products,
        keyword,
        categoryFilter,
        brandFilter,
        statusFilter,
    ]);

    const totalPages = Math.ceil(
        filteredProducts.length / itemsPerPage
    );

    // Giữ trang hiện tại hợp lệ nếu xóa sản phẩm cuối cùng của trang.
    useEffect(() => {
        if (totalPages > 0 && currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    const startIndex =
        (currentPage - 1) * itemsPerPage;

    const currentProducts =
        filteredProducts.slice(
            startIndex,
            startIndex + itemsPerPage
        );

    useEffect(() => {
        setCurrentPage(1);
    }, [
        keyword,
        categoryFilter,
        brandFilter,
        statusFilter,
    ]);

    const handleChange = (e) => {
        const { name, value } = e.target;

        setForm((prev) => ({
            ...prev,
            [name]: value,
        }));
    };

    const emptyVariantDraft = () => ({
        id: null,
        kichCoId: "",
        mauSacId: "",
        giaBan: "",
        soLuongTon: "0",
        maSku: "",
        trangThai: "HOAT_DONG",
    });

    const openCreate = async () => {
        setEditingId(null);
        setForm(emptyForm);
        setVariantDrafts([emptyVariantDraft()]);
        setQuickPrice("");
        setQuickQuantity("");
        setShowModal(true);
        try {
            const response = await fetch(`${API}/san-pham/ma-moi`);
            const data = response.ok ? await response.json() : null;
            if (data?.maSanPham) {
                setForm((current) => ({ ...current, maSanPham: data.maSanPham }));
            }
        } catch (error) {
            console.warn("Không tải được mã sản phẩm xem trước; Backend sẽ tự sinh mã khi lưu.", error);
        }
    };

    const openEdit = async (product) => {
        setEditingId(product.id);
        setQuickPrice("");
        setQuickQuantity("");
        setForm({
            maSanPham: product.maSanPham || "",
            tenSanPham: product.tenSanPham || "",
            danhMucId: product.danhMuc?.id || "",
            thuongHieuId: product.thuongHieu?.id || "",
            chatLieu: product.chatLieu || "",
            kieuDang: product.kieuDang || "",
            xuatXu: product.xuatXu || "",
            moTa: product.moTa || "",
            hinhAnh: product.hinhAnh || "",
            trangThai: product.trangThai || "HOAT_DONG",
        });
        try {
            const response = await fetch(`${API}/san-pham/${product.id}/chi-tiet`);
            const data = response.ok ? await response.json() : [];
            const rows = Array.isArray(data) ? data.map((variant) => ({
                id: variant.id,
                kichCoId: String(variant.kichCo?.id || ""),
                mauSacId: String(variant.mauSac?.id || ""),
                giaBan: String(variant.giaBan ?? ""),
                soLuongTon: String(variant.soLuongTon ?? 0),
                originalSoLuongTon: Number(variant.soLuongTon ?? 0),
                maSku: variant.maSku || "",
                trangThai: variant.trangThai || "HOAT_DONG",
            })) : [];
            setVariantDrafts(rows.length ? [...rows, emptyVariantDraft()] : [emptyVariantDraft()]);
        } catch (error) {
            console.error("Không tải được biến thể sản phẩm:", error);
            setVariantDrafts([emptyVariantDraft()]);
        }
        setShowModal(true);
    };

    const updateVariantDraft = (index, field, value) => {
        setVariantDrafts((current) => current.map((row, rowIndex) =>
            rowIndex === index ? { ...row, [field]: value } : row
        ));
    };

    const addVariantDraft = () => setVariantDrafts((current) => [...current, emptyVariantDraft()]);

    // Giá chung và số lượng chung áp dụng cho tất cả biến thể đang hiển thị.
    const applyCommonValues = () => {
        const hasPrice = quickPrice !== "";
        const hasQuantity = quickQuantity !== "";

        if (!hasPrice && !hasQuantity) {
            alert("Vui lòng nhập Giá chung hoặc Số lượng chung trước khi áp dụng.");
            return;
        }
        if (hasPrice && (!Number.isFinite(Number(quickPrice)) || Number(quickPrice) <= 0)) {
            alert("Giá chung phải là số lớn hơn 0.");
            return;
        }
        if (hasQuantity && (!Number.isInteger(Number(quickQuantity)) || Number(quickQuantity) < 0)) {
            alert("Số lượng chung phải là số nguyên lớn hơn hoặc bằng 0.");
            return;
        }

        setVariantDrafts((current) => current.map((row) => ({
            ...row,
            ...(hasPrice ? { giaBan: quickPrice } : {}),
            ...(hasQuantity ? { soLuongTon: quickQuantity } : {}),
        })));
    };

    const removeVariantDraft = (index) => setVariantDrafts((current) => current.filter((_, i) => i !== index));

    const taoMaSku = (maSanPham, sizeId, colorId) => {
        const size = sizes.find((item) => String(item.id) === String(sizeId));
        const color = colors.find((item) => String(item.id) === String(colorId));
        const clean = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
            .replace(/đ/g, "d").replace(/Đ/g, "D").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toUpperCase();
        return `${clean(maSanPham)}-${clean(size?.tenKichCo || sizeId)}-${clean(color?.tenMau || colorId)}`;
    };

    // ⭐ SỬA — thêm async
    const openDetail = async (sp) => {
        setSelectedProduct({
            ...sp,
            chiTiets: [],
            loadingChiTiet: true,
        });
        setShowDetail(true);

        try {
            const res = await fetch(`${API}/san-pham/${sp.id}/chi-tiet`);
            const data = res.ok ? await res.json() : [];
            const chiTiets = Array.isArray(data) ? data : [];

            setSelectedProduct({
                ...sp,
                chiTiets,
                loadingChiTiet: false,
            });
        } catch (err) {
            console.error("Lỗi tải chi tiết:", err);
            setSelectedProduct({
                ...sp,
                chiTiets: [],
                loadingChiTiet: false,
            });
        }
    };

    const closeDetail = () => {
        setShowDetail(false);
        setSelectedProduct(null);
    };

    const handleProductImageChange = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";

        if (!file) return;

        // Kiểm tra định dạng ảnh
        if (!file.type.startsWith("image/")) {
            alert("Vui lòng chọn một tệp hình ảnh!");
            return;
        }

        // Giới hạn dung lượng 5MB
        if (file.size > 5 * 1024 * 1024) {
            alert("Ảnh tối đa 5MB!");
            return;
        }

        const formData = new FormData();
        formData.append("file", file);
        formData.append("folder", "san-pham");

        try {
            setImageUploading(true);

            const response = await fetch(`${API}/upload`, {
                method: "POST",
                body: formData,
            });

            const result = await response.json().catch(() => ({}));

            if (!response.ok || !result.url) {
                throw new Error(
                    result.message || "Tải ảnh lên thất bại!"
                );
            }

            // Lưu đường dẫn ảnh vào form sản phẩm
            setForm((prev) => ({
                ...prev,
                hinhAnh: result.url,
            }));

            alert("Tải ảnh lên thành công!");

        } catch (err) {
            alert(err.message || "Không thể tải ảnh lên!");
        } finally {
            setImageUploading(false);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (imageUploading) {
            alert("Vui lòng đợi ảnh tải lên hoàn tất!");
            return;
        }

        const partiallyFilled = variantDrafts.some((row) =>
            (row.kichCoId || row.mauSacId || row.giaBan !== "") &&
            (!row.kichCoId || !row.mauSacId || row.giaBan === "")
        );
        const validDrafts = variantDrafts.filter((row) =>
            row.kichCoId && row.mauSacId && row.giaBan !== ""
        );

        if (!form.danhMucId) {
            alert("Vui lòng chọn danh mục sản phẩm.");
            return;
        }
        if (!form.thuongHieuId) {
            alert("Vui lòng chọn thương hiệu sản phẩm.");
            return;
        }
        if (!form.tenSanPham.trim()) {
            alert("Vui lòng nhập tên sản phẩm.");
            return;
        }
        if (partiallyFilled) {
            alert("Vui lòng chọn đầy đủ size, màu sắc và giá bán cho từng biến thể.");
            return;
        }
        if (validDrafts.length === 0) {
            alert("Bạn cần thêm ít nhất một biến thể size/màu và giá bán để khách hàng có thể mua sản phẩm.");
            return;
        }
        const invalidColorRow = validDrafts.find((row) => {
            const color = colors.find((item) => String(item.id) === String(row.mauSacId));
            return !color || !laMauDuocPhep(color.tenMau);
        });
        if (invalidColorRow) {
            alert("FShop chỉ cho phép màu Đen hoặc Trắng. Vui lòng đổi các biến thể màu cũ sang Đen/Trắng trước khi lưu.");
            return;
        }
        const seenCombinations = new Set();
        const duplicateVariant = validDrafts.find((row) => {
            const key = `${row.kichCoId}-${row.mauSacId}`;
            if (seenCombinations.has(key)) return true;
            seenCombinations.add(key);
            return false;
        });
        if (duplicateVariant) {
            const sizeName = sizes.find((item) => String(item.id) === String(duplicateVariant.kichCoId))?.tenKichCo || duplicateVariant.kichCoId;
            const colorName = colors.find((item) => String(item.id) === String(duplicateVariant.mauSacId))?.tenMau || duplicateVariant.mauSacId;
            alert(`Biến thể bị trùng: Size ${sizeName} – màu ${colorName}. Mỗi sản phẩm chỉ được có một biến thể cho cùng size và màu sắc.`);
            return;
        }
        if (validDrafts.some((row) => Number(row.giaBan) <= 0 || !Number.isFinite(Number(row.giaBan)))) {
            alert("Giá bán của từng biến thể phải lớn hơn 0.");
            return;
        }
        if (validDrafts.some((row) => !Number.isInteger(Number(row.soLuongTon)) || Number(row.soLuongTon) < 0)) {
            alert("Số lượng của mọi biến thể phải là số nguyên lớn hơn hoặc bằng 0.");
            return;
        }
        const hasStockChanges = validDrafts.some((row) => {
            const oldQuantity = row.id ? Number(row.originalSoLuongTon ?? row.soLuongTon) : 0;
            return Number(row.soLuongTon) !== oldQuantity;
        });
        if (hasStockChanges && !warehouses[0]?.id) {
            alert("Chưa có kho hàng mặc định. Hãy tạo kho trong mục Kho hàng trước khi điều chỉnh số lượng.");
            return;
        }

        try {
            setSaving(true);
            const payload = {
                maSanPham: form.maSanPham,
                tenSanPham: form.tenSanPham,
                danhMuc: { id: Number(form.danhMucId) },
                thuongHieu: { id: Number(form.thuongHieuId) },
                chatLieu: form.chatLieu,
                kieuDang: form.kieuDang,
                xuatXu: form.xuatXu,
                moTa: form.moTa,
                hinhAnh: form.hinhAnh,
                trangThai: form.trangThai,
            };

            const url = editingId ? `${API}/san-pham/${editingId}` : `${API}/san-pham`;
            const response = await fetch(url, {
                method: editingId ? "PUT" : "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            const responseText = await response.text();
            let savedProduct = null;
            try { savedProduct = responseText ? JSON.parse(responseText) : null; } catch { savedProduct = null; }
            if (!response.ok || !savedProduct?.id) {
                throw new Error(savedProduct?.message || savedProduct?.error || responseText || "Lưu sản phẩm thất bại");
            }

            // Lưu các biến thể song song để không phải chờ từng request nối tiếp nhau.
            const savedVariantResults = await Promise.all(validDrafts.map(async (row) => {
                const isNewVariant = !row.id;
                const sku = row.maSku || taoMaSku(savedProduct.maSanPham || form.maSanPham, row.kichCoId, row.mauSacId);
                const variantPayload = {
                    sanPham: { id: Number(savedProduct.id) },
                    kichCo: { id: Number(row.kichCoId) },
                    mauSac: { id: Number(row.mauSacId) },
                    maSku: sku,
                    giaBan: Number(row.giaBan),
                    // Tồn kho chỉ thay đổi qua phiếu điều chỉnh để giữ lịch sử.
                    soLuongTon: 0,
                    trangThai: row.trangThai || "HOAT_DONG",
                };
                const variantResponse = await fetch(
                    isNewVariant ? `${API}/san-pham-chi-tiet` : `${API}/san-pham-chi-tiet/${row.id}`,
                    {
                        method: isNewVariant ? "POST" : "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(variantPayload),
                    }
                );
                const variantText = await variantResponse.text();
                let savedVariant = null;
                try { savedVariant = variantText ? JSON.parse(variantText) : null; } catch { savedVariant = null; }
                if (!variantResponse.ok || !savedVariant?.id) {
                    throw new Error(savedVariant?.message || savedVariant?.error || variantText || `Không lưu được biến thể ${sku}`);
                }
                const previousQuantity = isNewVariant
                    ? 0
                    : Number(row.originalSoLuongTon ?? row.soLuongTon);
                const requestedQuantity = Number(row.soLuongTon);
                return {
                    savedVariant,
                    stockAdjustment: requestedQuantity !== previousQuantity ? {
                        sanPhamChiTietId: savedVariant.id,
                        soLuong: requestedQuantity - previousQuantity,
                        donGia: Number(row.giaBan),
                    } : null,
                };
            }));
            const stockAdjustmentItems = savedVariantResults
                .map((item) => item.stockAdjustment)
                .filter(Boolean);

            // Dùng phiếu điều chỉnh kho để đồng bộ tồn biến thể, bảng tồn kho và lịch sử biến động.
            // Số lượng âm là giảm tồn; số lượng dương là tăng tồn.
            if (stockAdjustmentItems.length > 0) {
                const adjustmentResponse = await fetch(`${API}/kho/phieu`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        maPhieu: `DC-${Date.now()}`,
                        loaiPhieu: "DIEU_CHINH",
                        khoId: Number(warehouses[0].id),
                        lyDo: "Điều chỉnh số lượng khi sửa sản phẩm",
                        ghiChu: `Điều chỉnh từ màn hình quản lý sản phẩm ${savedProduct.maSanPham || form.maSanPham}`,
                        chiTiet: stockAdjustmentItems,
                    }),
                });
                const adjustmentText = await adjustmentResponse.text();
                if (!adjustmentResponse.ok) {
                    let adjustmentError = null;
                    try { adjustmentError = adjustmentText ? JSON.parse(adjustmentText) : null; } catch { adjustmentError = null; }
                    throw new Error(adjustmentError?.message || adjustmentError?.error || adjustmentText || "Không thể điều chỉnh tồn kho. Vui lòng kiểm tra lại số lượng và kho hàng.");
                }
            }

            // Tải lại dữ liệu sau khi API lưu sản phẩm, biến thể và tồn kho thành công.
            // Chỉ đóng form khi dữ liệu mới đã được nạp xong.
            await loadData();
            // Báo cho các tab khách hàng đang mở tải lại danh sách sản phẩm mới.
            try { localStorage.setItem("fshop:products-updated", String(Date.now())); } catch { /* bỏ qua nếu storage bị chặn */ }

            setShowModal(false);
            setForm(emptyForm);

            // Sau khi thêm mới, quay về trang đầu để thấy sản phẩm vừa tạo.
            if (!editingId) {
                setCurrentPage(1);
            }

            setEditingId(null);
            setVariantDrafts([]);
        } catch (err) {
            alert(err.message || "Có lỗi xảy ra khi lưu sản phẩm và biến thể.");
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        const confirmDelete = window.confirm(
            "Bạn có chắc chắn muốn xóa sản phẩm này không?"
        );

        if (!confirmDelete) return;
        if (deletingIds.includes(id)) return;

        setDeletingIds((current) => [...current, id]);

        try {
            const response = await fetch(`${API}/san-pham/${id}`, {
                method: "DELETE",
            });

            if (!response.ok) {
                let message = "Xóa sản phẩm thất bại.";
                try {
                    const result = await response.json();
                    message = result.message || result.error || message;
                } catch {
                    // Giữ thông báo mặc định nếu server không trả JSON.
                }
                throw new Error(message);
            }

            // Cập nhật giao diện ngay, không gọi loadData() hoặc tải lại trang.
            const nextProducts = products.filter((product) => product.id !== id);
            const nextStock = { ...stockByProductId };
            delete nextStock[id];
            setProducts(nextProducts);
            setStockByProductId(nextStock);

            // Đồng bộ cache để lần mở trang tiếp theo không hiện lại sản phẩm vừa xóa.
            const cached = readProductsCache() || {};
            writeProductsCache({
                ...cached,
                products: nextProducts,
                stockByProductId: nextStock,
            });
            // Đồng bộ tab khách hàng sau khi Admin xóa/ẩn sản phẩm.
            try { localStorage.setItem("fshop:products-updated", String(Date.now())); } catch { /* bỏ qua nếu storage bị chặn */ }

        } catch (err) {
            alert(err.message || "Có lỗi xảy ra khi xóa sản phẩm.");
        } finally {
            setDeletingIds((current) => current.filter((itemId) => itemId !== id));
        }
    };

    const resetFilter = () => {
        setKeyword("");
        setCategoryFilter("");
        setBrandFilter("");
        setStatusFilter("");
    };

    // ⭐ Format tiền
    const formatGia = (gia) => {
        if (!gia && gia !== 0) return "—";
        return Number(gia).toLocaleString("vi-VN") + "đ";
    };

    return (
        <div className="admin-products">

            {/* HEADER */}
            <div className="products-header">
                <div>
                    <h1>Quản lý sản phẩm</h1>
                    <p>Quản lý thông tin, biến thể và tồn kho sản phẩm.</p>
                </div>
                <button
                    type="button"
                    className="btn-primary"
                    onClick={openCreate}
                >
                    + Thêm sản phẩm
                </button>
            </div>



            {/* FILTER */}
            <div className="products-filter">
                {/* ... nội dung filter cũ giữ nguyên ... */}

                <div className="filter-search">
                    <span>🔍</span>

                    <input
                        value={keyword}
                        onChange={(e) =>
                            setKeyword(e.target.value)
                        }
                        placeholder="Tìm theo mã hoặc tên sản phẩm..."
                    />
                </div>

                <select
                    value={categoryFilter}
                    onChange={(e) =>
                        setCategoryFilter(e.target.value)
                    }
                >
                    <option value="">Tất cả danh mục</option>

                    {categories.map((category) => (
                        <option
                            key={category.id}
                            value={category.id}
                        >
                            {category.tenDanhMuc}
                        </option>
                    ))}
                </select>

                <select
                    value={brandFilter}
                    onChange={(e) =>
                        setBrandFilter(e.target.value)
                    }
                >
                    <option value="">Tất cả thương hiệu</option>

                    {brands.map((brand) => (
                        <option
                            key={brand.id}
                            value={brand.id}
                        >
                            {brand.tenThuongHieu}
                        </option>
                    ))}
                </select>

                <select
                    value={statusFilter}
                    onChange={(e) =>
                        setStatusFilter(e.target.value)
                    }
                >
                    <option value="">Tất cả trạng thái</option>
                    <option value="HOAT_DONG">
                        Hoạt động
                    </option>
                    <option value="NGUNG_HOAT_DONG">
                        Ngừng hoạt động
                    </option>
                </select>

                <button
                    className="btn-reset"
                    onClick={resetFilter}
                >
                    Đặt lại
                </button>
            </div>


            <div className="products-card">

                <div className="products-card-header">
                    <div>
                        <strong>Danh sách sản phẩm</strong>

                        <span>
              {filteredProducts.length} sản phẩm
            </span>
                    </div>
                </div>

                {loading && (
                    <div className="products-loading">
                        Đang tải sản phẩm...
                    </div>
                )}

                {error && (
                    <div className="products-error">
                        {error}
                    </div>
                )}

                {!loading && !error && (
                    <div className="table-wrapper">

                        <table className="products-table">

                            <thead>
                            <tr>
                                <th>Ảnh</th>
                                <th>Mã SP</th>
                                <th>Tồn kho</th>
                                <th>Tên sản phẩm</th>
                                <th>Danh mục</th>
                                <th>Thương hiệu</th>
                                <th>Xuất xứ</th>
                                <th>Trạng thái</th>
                                <th>Thao tác</th>
                            </tr>
                            </thead>

                            <tbody>

                            {currentProducts.map((product) => (
                                <tr key={product.id}>

                                    <td>
                                        <div className="product-image">
                                            <img
                                                src={layAnhSanPhamAdmin(product)}
                                                alt={product.tenSanPham || "Sản phẩm"}
                                                onError={(e) => {
                                                    e.currentTarget.onerror = null;
                                                    e.currentTarget.src = ANH_DU_PHONG;
                                                }}
                                            />
                                        </div>
                                    </td>

                                    <td>
                                        <strong>
                                            {product.maSanPham || "-"}
                                        </strong>
                                    </td>

                                    <td>
                                        {stockByProductId[product.id] == null ? (
                                            <span title="Chưa tải được số lượng tồn kho">—</span>
                                        ) : (
                                            <span
                                                style={{
                                                    display: "inline-flex",
                                                    alignItems: "center",
                                                    justifyContent: "center",
                                                    minWidth: 38,
                                                    padding: "5px 9px",
                                                    borderRadius: 999,
                                                    fontWeight: 700,
                                                    fontSize: 13,
                                                    color: stockByProductId[product.id] === 0
                                                        ? "#dc2626"
                                                        : stockByProductId[product.id] <= 5
                                                            ? "#b45309"
                                                            : "#15803d",
                                                    background: stockByProductId[product.id] === 0
                                                        ? "#fee2e2"
                                                        : stockByProductId[product.id] <= 5
                                                            ? "#fef3c7"
                                                            : "#dcfce7",
                                                }}
                                                title={stockByProductId[product.id] === 0
                                                    ? "Hết hàng"
                                                    : stockByProductId[product.id] <= 5
                                                        ? "Sắp hết hàng"
                                                        : "Còn hàng"}
                                            >
                                                {stockByProductId[product.id]}
                                            </span>
                                        )}
                                    </td>

                                    <td>
                                        <div className="product-name">
                                            {product.tenSanPham}
                                        </div>

                                        <small>
                                            ID: {product.id}
                                        </small>
                                    </td>

                                    <td>
                                        {product.danhMuc?.tenDanhMuc || "-"}
                                    </td>

                                    <td>
                                        {product.thuongHieu?.tenThuongHieu || "-"}
                                    </td>

                                    <td>
                                        {product.xuatXu || "-"}
                                    </td>

                                    <td>
                      <span
                          className={
                              product.trangThai ===
                              "HOAT_DONG"
                                  ? "status active"
                                  : "status inactive"
                          }
                      >
                        {product.trangThai ===
                        "HOAT_DONG"
                            ? "Hoạt động"
                            : "Ngừng hoạt động"}
                      </span>
                                    </td>

                                    <td>
                                        <div className="action-buttons">

                                            <button
                                                className="btn-edit"
                                                onClick={() =>
                                                    openEdit(product)
                                                }
                                            >
                                                Sửa
                                            </button>

                                            <button
                                                className="btn-delete"
                                                disabled={deletingIds.includes(product.id)}
                                                onClick={() => handleDelete(product.id)}
                                            >
                                                {deletingIds.includes(product.id) ? "Đang xóa..." : "Xóa"}
                                            </button>

                                            <button
                                                type="button"
                                                className="btn-edit"
                                                onClick={() => openDetail(product)}
                                                style={{ marginRight: 6, background: "#111", color: "#fff" }}
                                            >
                                                Xem
                                            </button>
                                        </div>
                                    </td>

                                </tr>
                            ))}

                            </tbody>

                        </table>

                        {totalPages > 1 && (
                            <div
                                style={{
                                    display: "flex",
                                    justifyContent: "center",
                                    alignItems: "center",
                                    gap: "8px",
                                    padding: "18px 0"
                                }}
                            >
                                <button
                                    type="button"
                                    onClick={() =>
                                        setCurrentPage(
                                            (page) => page - 1
                                        )
                                    }
                                    disabled={currentPage === 1}
                                    style={{
                                        minWidth: "38px",
                                        height: "38px",
                                        border: "1px solid #ddd",
                                        borderRadius: "8px",
                                        background: "#fff",
                                        cursor:
                                            currentPage === 1
                                                ? "not-allowed"
                                                : "pointer"
                                    }}
                                >
                                    ←
                                </button>

                                {Array.from(
                                    { length: totalPages },
                                    (_, index) => index + 1
                                ).map((page) => (
                                    <button
                                        key={page}
                                        type="button"
                                        onClick={() =>
                                            setCurrentPage(page)
                                        }
                                        style={{
                                            minWidth: "38px",
                                            height: "38px",
                                            border: "1px solid #ddd",
                                            borderRadius: "8px",
                                            background:
                                                currentPage === page
                                                    ? "#d94b3f"
                                                    : "#fff",
                                            color:
                                                currentPage === page
                                                    ? "#fff"
                                                    : "#222",
                                            cursor: "pointer",
                                            fontWeight:
                                                currentPage === page
                                                    ? 600
                                                    : 400
                                        }}
                                    >
                                        {page}
                                    </button>
                                ))}

                                <button
                                    type="button"
                                    onClick={() =>
                                        setCurrentPage(
                                            (page) => page + 1
                                        )
                                    }
                                    disabled={
                                        currentPage === totalPages
                                    }
                                    style={{
                                        minWidth: "38px",
                                        height: "38px",
                                        border: "1px solid #ddd",
                                        borderRadius: "8px",
                                        background: "#fff",
                                        cursor:
                                            currentPage === totalPages
                                                ? "not-allowed"
                                                : "pointer"
                                    }}
                                >
                                    →
                                </button>
                            </div>
                        )}

                        {filteredProducts.length === 0 && (
                            <div className="empty-products">
                                <div>👟</div>

                                <h3>
                                    Không tìm thấy sản phẩm
                                </h3>

                                <p>
                                    Hãy thử thay đổi bộ lọc hoặc thêm
                                    sản phẩm mới.
                                </p>
                            </div>
                        )}

                    </div>
                )}
            </div>

            {showModal && (
                <div
                    className="modal-overlay"
                    onMouseDown={() =>
                        setShowModal(false)
                    }
                >
                    <div
                        className="product-modal"
                        onMouseDown={(e) =>
                            e.stopPropagation()
                        }
                    >

                        <div className="modal-header">

                            <div>
                                <h2>
                                    {editingId
                                        ? "Chỉnh sửa sản phẩm"
                                        : "Thêm sản phẩm"}
                                </h2>

                                <p>
                                    Nhập thông tin sản phẩm
                                </p>
                            </div>

                            <button
                                className="modal-close"
                                onClick={() =>
                                    setShowModal(false)
                                }
                            >
                                ×
                            </button>

                        </div>

                        <form onSubmit={handleSubmit}>

                            <div className="form-grid">

                                <div className="form-group">
                                    <label>
                                        Mã sản phẩm *
                                    </label>

                                    <input
                                        name="maSanPham"
                                        value={form.maSanPham}
                                        readOnly={editingId == null}
                                        onChange={handleChange}
                                        required
                                        placeholder="Mã sẽ tự sinh khi tạo sản phẩm"
                                    />
                                    {!editingId && <small className="product-auto-code-note">Mã sản phẩm được hệ thống tự động cấp và không trùng mã đã sử dụng.</small>}
                                </div>

                                <div className="form-group">
                                    <label>
                                        Tên sản phẩm *
                                    </label>

                                    <input
                                        name="tenSanPham"
                                        value={form.tenSanPham}
                                        onChange={handleChange}
                                        required
                                        placeholder="VD: Nike Air Max"
                                    />
                                </div>

                                <div className="form-group">
                                    <label>
                                        Danh mục *
                                    </label>

                                    <select
                                        name="danhMucId"
                                        value={form.danhMucId}
                                        onChange={handleChange}
                                        required
                                    >
                                        <option value="">
                                            Chọn danh mục
                                        </option>

                                        {categories
                                            .filter((category) =>
                                                ["HOAT_DONG", "ACTIVE"].includes(category.trangThai) ||
                                                String(category.id) === String(form.danhMucId)
                                            )
                                            .map((category) => (
                                                <option
                                                    key={category.id}
                                                    value={category.id}
                                                >
                                                    {category.tenDanhMuc}
                                                </option>
                                            ))}
                                    </select>
                                </div>

                                <div className="form-group">
                                    <label>
                                        Thương hiệu *
                                    </label>

                                    <select
                                        name="thuongHieuId"
                                        value={form.thuongHieuId}
                                        onChange={handleChange}
                                        required
                                    >
                                        <option value="">
                                            Chọn thương hiệu
                                        </option>

                                        {brands
                                            .filter((brand) =>
                                                ["HOAT_DONG", "ACTIVE"].includes(brand.trangThai) ||
                                                String(brand.id) === String(form.thuongHieuId)
                                            )
                                            .map((brand) => (
                                                <option
                                                    key={brand.id}
                                                    value={brand.id}
                                                >
                                                    {brand.tenThuongHieu}
                                                </option>
                                            ))}
                                    </select>
                                </div>

                                <div className="form-group">
                                    <label>
                                        Chất liệu
                                    </label>

                                    <select
                                        name="chatLieu"
                                        value={form.chatLieu || ""}
                                        onChange={handleChange}
                                    >
                                        <option value="">Chọn chất liệu</option>
                                        {gopLuaChon(CHAT_LIEU_MAC_DINH, products.map((product) => product.chatLieu), form.chatLieu).map((item) => (
                                            <option key={item} value={item}>{item}</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="form-group">
                                    <label>
                                        Kiểu dáng
                                    </label>

                                    <select
                                        name="kieuDang"
                                        value={form.kieuDang || ""}
                                        onChange={handleChange}
                                    >
                                        <option value="">Chọn kiểu dáng</option>
                                        {gopLuaChon(KIEU_DANG_MAC_DINH, products.map((product) => product.kieuDang), form.kieuDang).map((item) => (
                                            <option key={item} value={item}>{item}</option>
                                        ))}
                                    </select>
                                </div>

                                <div className="form-group">
                                    <label>
                                        Xuất xứ
                                    </label>

                                    <input
                                        name="xuatXu"
                                        value={form.xuatXu}
                                        onChange={handleChange}
                                        placeholder="VD: Việt Nam"
                                    />
                                </div>

                                <div className="form-group">
                                    <label>
                                        Trạng thái
                                    </label>

                                    <select
                                        name="trangThai"
                                        value={form.trangThai}
                                        onChange={handleChange}
                                    >
                                        <option value="HOAT_DONG">
                                            Hoạt động
                                        </option>

                                        <option value="NGUNG_HOAT_DONG">
                                            Ngừng hoạt động
                                        </option>
                                    </select>
                                </div>

                                <div className="form-group full">
                                    <label>Ảnh sản phẩm</label>

                                    {/* Nút upload ảnh */}
                                    <div className="product-image-upload">

                                        <input
                                            type="file"
                                            accept="image/png,image/jpeg,image/webp,image/gif"
                                            id="product-image-file"
                                            className="product-image-file"
                                            onChange={handleProductImageChange}
                                        />

                                        <label
                                            htmlFor="product-image-file"
                                            className={`product-image-upload-button ${
                                                imageUploading ? "is-loading" : ""
                                            }`}
                                        >
                                            {imageUploading
                                                ? "Đang tải ảnh..."
                                                : "↑ Tải ảnh từ máy tính"}
                                        </label>

                                        <span className="product-image-upload-hint">
            PNG, JPG, WEBP, GIF · Tối đa 5MB
        </span>
                                    </div>

                                    {/* Xem trước ảnh */}
                                    {form.hinhAnh && (
                                        <div className="product-image-preview">

                                            <img
                                                src={anhUrl(form.hinhAnh)}
                                                alt="Ảnh sản phẩm"
                                            />

                                            <button
                                                type="button"
                                                className="product-image-remove"
                                                onClick={() =>
                                                    setForm((prev) => ({
                                                        ...prev,
                                                        hinhAnh: "",
                                                    }))
                                                }
                                            >
                                                Xóa ảnh
                                            </button>

                                        </div>
                                    )}

                                    {/* Vẫn hỗ trợ nhập link ảnh */}
                                    <label htmlFor="product-image-url">
                                        Hoặc nhập link hình ảnh
                                    </label>

                                    <input
                                        id="product-image-url"
                                        name="hinhAnh"
                                        value={form.hinhAnh}
                                        onChange={handleChange}
                                        placeholder="https://..."
                                    />
                                </div>

                                <div className="form-group full">
                                    <label>
                                        Mô tả
                                    </label>

                                    <textarea
                                        name="moTa"
                                        value={form.moTa}
                                        onChange={handleChange}
                                        rows="4"
                                        placeholder="Mô tả sản phẩm..."
                                    />
                                </div>

                            </div>

                            <section className="product-variant-editor">
                                <div className="product-variant-editor-heading">
                                    <div>
                                        <h3>Biến thể sản phẩm</h3>
                                        <p>Chọn size, màu sắc; có thể nhập nhanh giá và số lượng chung cho các biến thể.</p>
                                    </div>
                                    <button type="button" className="variant-add-button" onClick={addVariantDraft}>+ Thêm biến thể</button>
                                </div>

                                <div className="variant-quick-entry">
                                    <div className="variant-quick-entry-title">
                                        <strong>Nhập nhanh cho biến thể</strong>
                                        <span>Giá và số lượng áp dụng cho tất cả biến thể.</span>
                                    </div>
                                    <div className="variant-quick-entry-fields">
                                        <label>
                                            Giá chung (VNĐ)
                                            <input
                                                type="number"
                                                min="1"
                                                step="1"
                                                value={quickPrice}
                                                onChange={(event) => setQuickPrice(event.target.value)}
                                                placeholder="Nhập giá chung"
                                            />
                                        </label>
                                        <label>
                                            Số lượng chung
                                            <input
                                                type="number"
                                                min="0"
                                                step="1"
                                                value={quickQuantity}
                                                onChange={(event) => setQuickQuantity(event.target.value)}
                                                placeholder="Nhập số lượng chung"
                                            />
                                        </label>
                                        <button type="button" onClick={applyCommonValues}>
                                            Áp dụng
                                        </button>
                                    </div>
                                </div>

                                {variantDrafts.map((row, index) => (
                                    <div className="product-variant-draft" key={row.id || `new-${index}`}>
                                        <div className="variant-draft-title">
                                            <strong>{row.id ? `Biến thể ${row.maSku || index + 1}` : `Biến thể mới ${index + 1}`}</strong>
                                            {row.id ? null : <span>SKU sẽ tự tạo khi lưu</span>}
                                        </div>
                                        <div className="variant-draft-fields">
                                            <label>
                                                Size *
                                                <select value={row.kichCoId} onChange={(event) => updateVariantDraft(index, "kichCoId", event.target.value)}>
                                                    <option value="">Chọn size</option>
                                                    {sizes
                                                        .filter((size) => {
                                                            const numericSize = Number(String(size.tenKichCo || "").trim());
                                                            const isAllowedSize = Number.isInteger(numericSize) && numericSize >= 39 && numericSize <= 44;
                                                            const isCurrentlySelected = String(size.id) === String(row.kichCoId);
                                                            const isActive = ["HOAT_DONG", "ACTIVE"].includes(String(size.trangThai || "").toUpperCase());
                                                            // Chỉ cho chọn size 39–44; vẫn giữ size cũ đang gắn với biến thể
                                                            // để người quản trị có thể mở/sửa sản phẩm cũ và đổi sang size hợp lệ.
                                                            return (isAllowedSize && isActive) || isCurrentlySelected;
                                                        })
                                                        .sort((a, b) => Number(a.tenKichCo) - Number(b.tenKichCo))
                                                        .map((size) => {
                                                            const numericSize = Number(String(size.tenKichCo || "").trim());
                                                            const isLegacySize = !Number.isInteger(numericSize) || numericSize < 39 || numericSize > 44;
                                                            return (
                                                                <option key={size.id} value={size.id}>
                                                                    {size.tenKichCo}{isLegacySize ? " (size cũ – hãy đổi sang 39–44)" : ""}
                                                                </option>
                                                            );
                                                        })}
                                                </select>
                                            </label>
                                            <label>
                                                Màu sắc *
                                                <select value={row.mauSacId} onChange={(event) => updateVariantDraft(index, "mauSacId", event.target.value)}>
                                                    <option value="">Chọn màu</option>
                                                    {colors.filter((color) =>
                                                        laMauDuocPhep(color.tenMau) &&
                                                        (["HOAT_DONG", "ACTIVE"].includes(color.trangThai) || String(color.id) === String(row.mauSacId))
                                                    ).map((color) => (
                                                        <option key={color.id} value={color.id}>{["den", "black"].includes(normalizeImageText(color.tenMau)) ? "Đen" : "Trắng"}</option>
                                                    ))}
                                                </select>
                                            </label>
                                            <label>
                                                Giá bán (VNĐ) *
                                                <input type="number" min="1" step="1" value={row.giaBan} onChange={(event) => updateVariantDraft(index, "giaBan", event.target.value)} placeholder="Nhập giá bán tùy ý (VNĐ)" />
                                            </label>
                                            <label>
                                                Số lượng
                                                <input type="number" min="0" step="1" value={row.soLuongTon} onChange={(event) => updateVariantDraft(index, "soLuongTon", event.target.value)} placeholder="0" />

                                            </label>
                                        </div>
                                        <div className="variant-draft-footer">
                                            {row.id ? <span>SKU: {row.maSku || "Tự động"}</span> : <span>Size + màu tạo thành một biến thể riêng.</span>}
                                            <button type="button" onClick={() => removeVariantDraft(index)} disabled={variantDrafts.length === 1 || Boolean(row.id)}>Xóa dòng</button>
                                        </div>
                                    </div>
                                ))}
                                {sizes.length === 0 || colors.length === 0 ? (
                                    <p className="variant-editor-warning">Chưa tải được danh sách size hoặc màu. Hãy kiểm tra mục Kích cỡ và Màu sắc trong Admin.</p>
                                ) : null}
                            </section>

                            <div className="modal-footer">

                                <button
                                    type="button"
                                    className="btn-cancel"
                                    onClick={() =>
                                        setShowModal(false)
                                    }
                                >
                                    Hủy
                                </button>

                                <button
                                    type="submit"
                                    className="btn-primary"
                                    disabled={saving}
                                >
                                    {saving
                                        ? "Đang lưu..."
                                        : editingId
                                            ? "Lưu thay đổi"
                                            : "Thêm sản phẩm"}
                                </button>

                            </div>

                        </form>

                    </div>
                </div>
            )}

            {/* ⭐ MODAL XEM CHI TIẾT SẢN PHẨM — CÓ BẢNG BIẾN THỂ */}
            {showDetail && selectedProduct && (
                <div
                    className="modal-overlay"
                    onMouseDown={closeDetail}
                >
                    <div
                        className="product-modal"
                        onMouseDown={(e) => e.stopPropagation()}
                        style={{ width: "min(1000px, 100%)" }}
                    >
                        <div className="modal-header">
                            <div>
                                <h2>Chi tiết sản phẩm</h2>
                                <p>Thông tin sản phẩm và các biến thể</p>
                            </div>
                            <button
                                className="modal-close"
                                onClick={closeDetail}
                            >
                                ×
                            </button>
                        </div>

                        <div style={{ padding: 24 }}>
                            {/* ===== THÔNG TIN SẢN PHẨM ===== */}
                            <div
                                style={{
                                    display: "grid",
                                    gridTemplateColumns: "220px 1fr",
                                    gap: 24,
                                    marginBottom: 28,
                                }}
                            >
                                <img
                                    src={layAnhSanPhamAdmin(selectedProduct)}
                                    onError={(e) => {
                                        e.currentTarget.onerror = null;
                                        e.currentTarget.src = ANH_DU_PHONG;
                                    }}
                                    alt={selectedProduct.tenSanPham}
                                    style={{
                                        width: "100%",
                                        borderRadius: 10,
                                        border: "1px solid #eee",
                                        objectFit: "cover",
                                    }}
                                />

                                <div>
                                    <div style={{ marginBottom: 16 }}>
                                        <span
                                            style={{
                                                display: "inline-block",
                                                padding: "4px 10px",
                                                background: "#f3f4f6",
                                                borderRadius: 6,
                                                fontSize: 12,
                                                fontWeight: 700,
                                                marginBottom: 8,
                                            }}
                                        >
                                            ID: {selectedProduct.id}
                                        </span>
                                        <h3
                                            style={{
                                                margin: "6px 0",
                                                fontSize: 20,
                                            }}
                                        >
                                            {selectedProduct.tenSanPham}
                                        </h3>
                                    </div>

                                    <table style={{ width: "100%", fontSize: 14 }}>
                                        <tbody>
                                        <tr>
                                            <td style={{ padding: "8px 0", color: "#888", width: 140 }}>
                                                Mã sản phẩm
                                            </td>
                                            <td style={{ padding: "8px 0", fontWeight: 600 }}>
                                                {selectedProduct.maSanPham || "—"}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style={{ padding: "8px 0", color: "#888" }}>
                                                Danh mục
                                            </td>
                                            <td style={{ padding: "8px 0", fontWeight: 600 }}>
                                                {selectedProduct.danhMuc?.tenDanhMuc || "—"}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style={{ padding: "8px 0", color: "#888" }}>
                                                Thương hiệu
                                            </td>
                                            <td style={{ padding: "8px 0", fontWeight: 600 }}>
                                                {selectedProduct.thuongHieu?.tenThuongHieu || "—"}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style={{ padding: "8px 0", color: "#888" }}>
                                                Xuất xứ
                                            </td>
                                            <td style={{ padding: "8px 0", fontWeight: 600 }}>
                                                {selectedProduct.xuatXu || "—"}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style={{ padding: "8px 0", color: "#888" }}>
                                                Chất liệu
                                            </td>
                                            <td style={{ padding: "8px 0", fontWeight: 600 }}>
                                                {selectedProduct.chatLieu || "—"}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style={{ padding: "8px 0", color: "#888" }}>
                                                Kiểu dáng
                                            </td>
                                            <td style={{ padding: "8px 0", fontWeight: 600 }}>
                                                {selectedProduct.kieuDang || "—"}
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style={{ padding: "8px 0", color: "#888" }}>
                                                Trạng thái
                                            </td>
                                            <td style={{ padding: "8px 0" }}>
                                                    <span
                                                        className={
                                                            selectedProduct.trangThai === "HOAT_DONG"
                                                                ? "status active"
                                                                : "status inactive"
                                                        }
                                                    >
                                                        {selectedProduct.trangThai === "HOAT_DONG"
                                                            ? "Hoạt động"
                                                            : "Ngừng hoạt động"}
                                                    </span>
                                            </td>
                                        </tr>
                                        <tr>
                                            <td style={{ padding: "8px 0", color: "#888" }}>
                                                Mô tả
                                            </td>
                                            <td style={{ padding: "8px 0" }}>
                                                {selectedProduct.moTa || "—"}
                                            </td>
                                        </tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* ===== BẢNG BIẾN THỂ ===== */}
                            <div>
                                <div
                                    style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        marginBottom: 12,
                                    }}
                                >
                                    <h3 style={{ margin: 0, fontSize: 18 }}>
                                        Biến thể sản phẩm
                                    </h3>
                                    <span style={{ fontSize: 13, color: "#888" }}>
                                        {selectedProduct.chiTiets?.length || 0} biến thể
                                    </span>
                                </div>

                                {selectedProduct.loadingChiTiet ? (
                                    <div
                                        style={{
                                            textAlign: "center",
                                            padding: 40,
                                            color: "#888",
                                        }}
                                    >
                                        Đang tải biến thể...
                                    </div>
                                ) : !selectedProduct.chiTiets ||
                                selectedProduct.chiTiets.length === 0 ? (
                                    <div
                                        style={{
                                            textAlign: "center",
                                            padding: 40,
                                            background: "#fafafa",
                                            borderRadius: 10,
                                            color: "#888",
                                        }}
                                    >
                                        Sản phẩm chưa có biến thể nào
                                    </div>
                                ) : (
                                    <div
                                        style={{
                                            border: "1px solid #eee",
                                            borderRadius: 10,
                                            overflow: "hidden",
                                        }}
                                    >
                                        <table
                                            style={{
                                                width: "100%",
                                                borderCollapse: "collapse",
                                                fontSize: 13,
                                            }}
                                        >
                                            <thead>
                                            <tr
                                                style={{
                                                    background: "#fafafa",
                                                    textAlign: "left",
                                                }}
                                            >
                                                <th style={{ padding: "12px 14px", color: "#666", fontWeight: 700, fontSize: 12, letterSpacing: 0.5, textTransform: "uppercase" }}>
                                                    SKU
                                                </th>
                                                <th style={{ padding: "12px 14px", color: "#666", fontWeight: 700, fontSize: 12, letterSpacing: 0.5, textTransform: "uppercase" }}>
                                                    Size
                                                </th>
                                                <th style={{ padding: "12px 14px", color: "#666", fontWeight: 700, fontSize: 12, letterSpacing: 0.5, textTransform: "uppercase" }}>
                                                    Màu
                                                </th>
                                                <th style={{ padding: "12px 14px", color: "#666", fontWeight: 700, fontSize: 12, letterSpacing: 0.5, textTransform: "uppercase", textAlign: "right" }}>
                                                    Giá bán
                                                </th>
                                                <th style={{ padding: "12px 14px", color: "#666", fontWeight: 700, fontSize: 12, letterSpacing: 0.5, textTransform: "uppercase", textAlign: "center" }}>
                                                    Tồn kho
                                                </th>
                                                <th style={{ padding: "12px 14px", color: "#666", fontWeight: 700, fontSize: 12, letterSpacing: 0.5, textTransform: "uppercase", textAlign: "center" }}>
                                                    Tối thiểu
                                                </th>
                                                <th style={{ padding: "12px 14px", color: "#666", fontWeight: 700, fontSize: 12, letterSpacing: 0.5, textTransform: "uppercase" }}>
                                                    Trạng thái
                                                </th>
                                            </tr>
                                            </thead>
                                            <tbody>
                                            {selectedProduct.chiTiets.map((ct) => {
                                                const tonKho = Number(ct.soLuongTon ?? 0);
                                                const toiThieu = Number(ct.soLuongToiThieu ?? 0);
                                                const sapHet = tonKho <= toiThieu && tonKho > 0;
                                                const hetHang = tonKho === 0;

                                                return (
                                                    <tr
                                                        key={ct.id}
                                                        style={{
                                                            borderTop: "1px solid #f0f0f0",
                                                        }}
                                                    >
                                                        <td style={{ padding: "12px 14px", fontFamily: "monospace", fontWeight: 600 }}>
                                                            {ct.maSku || "—"}
                                                        </td>
                                                        <td style={{ padding: "12px 14px" }}>
                                                            <strong>
                                                                {ct.kichCo?.tenKichCo || "—"}
                                                            </strong>
                                                        </td>
                                                        <td style={{ padding: "12px 14px" }}>
                                                            {ct.mauSac?.tenMau || "—"}
                                                        </td>
                                                        <td style={{ padding: "12px 14px", textAlign: "right", fontWeight: 700, color: "#e53935" }}>
                                                            {formatGia(ct.giaBan)}
                                                        </td>
                                                        <td style={{ padding: "12px 14px", textAlign: "center" }}>
                                                                <span
                                                                    style={{
                                                                        fontWeight: 700,
                                                                        color: hetHang
                                                                            ? "#e74c3c"
                                                                            : sapHet
                                                                                ? "#f39c12"
                                                                                : "#27ae60",
                                                                    }}
                                                                >
                                                                    {tonKho}
                                                                </span>
                                                        </td>
                                                        <td style={{ padding: "12px 14px", textAlign: "center", color: "#888" }}>
                                                            {toiThieu}
                                                        </td>
                                                        <td style={{ padding: "12px 14px" }}>
                                                                <span
                                                                    className={
                                                                        ct.trangThai === "HOAT_DONG"
                                                                            ? "status active"
                                                                            : "status inactive"
                                                                    }
                                                                >
                                                                    {ct.trangThai === "HOAT_DONG"
                                                                        ? "Hoạt động"
                                                                        : "Ngừng"}
                                                                </span>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            {/* ===== NÚT ===== */}
                            <div
                                style={{
                                    marginTop: 24,
                                    display: "flex",
                                    justifyContent: "flex-end",
                                    gap: 10,
                                }}
                            >
                                <button
                                    type="button"
                                    className="btn-cancel"
                                    onClick={() => {
                                        closeDetail();
                                        openEdit(selectedProduct);
                                    }}
                                >
                                    Sửa sản phẩm
                                </button>
                                <button
                                    type="button"
                                    className="btn-primary"
                                    onClick={closeDetail}
                                >
                                    Đóng
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}

export default AdminProducts;