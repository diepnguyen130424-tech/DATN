import { useEffect, useRef, useState } from "react";
import "./AITryOn.css";

const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:8080/api").replace(/\/$/, "");

/**
 * Modal thử giày bằng AI.
 * Props:
 *  - productId: number
 *  - productName: string
 *  - productImage: string (url ảnh giày, chỉ để preview)
 *  - onClose: () => void
 */
export default function AITryOn({ productId, productName, productImage, onClose }) {
    const inputRef = useRef(null);
    const [file, setFile] = useState(null);
    const [preview, setPreview] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [status, setStatus] = useState(
        "Chọn ảnh toàn thân hoặc nửa dưới (nhìn thấy chân) để AI tạo ảnh bạn mặc đôi giày này."
    );
    const [resultUrl, setResultUrl] = useState("");

    useEffect(() => {
        if (!file) {
            setPreview("");
            return undefined;
        }
        const url = URL.createObjectURL(file);
        setPreview(url);
        return () => URL.revokeObjectURL(url);
    }, [file]);

    const handleFile = (next) => {
        setError("");
        setResultUrl("");
        if (!next) return;
        if (!/^image\/(jpeg|png|webp)$/i.test(next.type)) {
            setError("Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP.");
            return;
        }
        if (next.size > 8 * 1024 * 1024) {
            setError("Ảnh tối đa 8MB.");
            return;
        }
        setFile(next);
        setStatus("Đã chọn ảnh. Nhấn \"Tạo ảnh thử giày\".");
    };

    const generate = async () => {
        if (!file || busy || !productId) return;
        setBusy(true);
        setError("");
        setResultUrl("");
        setStatus("AI đang tạo ảnh bạn mặc giày... (có thể mất 10–30 giây)");

        try {
            const body = new FormData();
            body.append("file", file);
            body.append("productId", String(productId));

            const res = await fetch(`${API_BASE}/ai/try-on`, {
                method: "POST",
                body,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data?.message || "Tạo ảnh thất bại.");
            }
            if (!data.imageBase64) {
                throw new Error("Server không trả về ảnh.");
            }
            const mime = data.mimeType || "image/png";
            setResultUrl(`data:${mime};base64,${data.imageBase64}`);
            setStatus("Xong! Đây là ảnh thử giày của bạn.");
        } catch (e) {
            setError(e.message || "Có lỗi xảy ra.");
            setStatus("Thử lại với ảnh rõ chân hơn nhé.");
        } finally {
            setBusy(false);
        }
    };

    const downloadResult = () => {
        if (!resultUrl) return;
        const a = document.createElement("a");
        a.href = resultUrl;
        a.download = `tryon-${productId || "giay"}.png`;
        a.click();
    };

    return (
        <div className="aitryon-overlay" onClick={onClose}>
            <div className="aitryon-modal" onClick={(e) => e.stopPropagation()}>
                <header className="aitryon-head">
                    <div>
                        <strong>Thử giày bằng AI</strong>
                        <span>{productName || "Sản phẩm"}</span>
                    </div>
                    <button type="button" className="aitryon-close" onClick={onClose} aria-label="Đóng">
                        ✕
                    </button>
                </header>

                <div className="aitryon-body">
                    <div className="aitryon-product">
                        {productImage ? (
                            <img src={productImage} alt={productName} />
                        ) : (
                            <div className="aitryon-ph">👟</div>
                        )}
                        <small>Giày sẽ được “mặc” lên ảnh của bạn</small>
                    </div>

                    <div className="aitryon-upload">
                        <input
                            ref={inputRef}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            hidden
                            onChange={(e) => handleFile(e.target.files?.[0])}
                        />
                        <button
                            type="button"
                            className="aitryon-pick"
                            onClick={() => inputRef.current?.click()}
                            disabled={busy}
                        >
                            {preview ? "Đổi ảnh khác" : "Chọn ảnh của bạn"}
                        </button>

                        {preview && (
                            <div className="aitryon-preview">
                                <img src={preview} alt="Ảnh của bạn" />
                            </div>
                        )}

                        <p className="aitryon-hint">
                            Nên dùng ảnh đứng, nhìn thấy bàn chân / giày đang mang. Ảnh càng rõ, kết quả càng đẹp.
                        </p>
                    </div>

                    {resultUrl && (
                        <div className="aitryon-result">
                            <img src={resultUrl} alt="Kết quả thử giày" />
                            <div className="aitryon-result-actions">
                                <button type="button" onClick={downloadResult}>
                                    Tải ảnh về
                                </button>
                            </div>
                        </div>
                    )}

                    <p className={`aitryon-status ${error ? "err" : ""}`}>
                        {error || status}
                    </p>
                </div>

                <footer className="aitryon-foot">
                    <button type="button" className="aitryon-cancel" onClick={onClose} disabled={busy}>
                        Đóng
                    </button>
                    <button
                        type="button"
                        className="aitryon-run"
                        onClick={generate}
                        disabled={!file || busy}
                    >
                        {busy ? "Đang tạo..." : "Tạo ảnh thử giày"}
                    </button>
                </footer>
            </div>
        </div>
    );
}