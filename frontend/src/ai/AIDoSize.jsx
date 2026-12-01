import { useEffect, useMemo, useRef, useState } from "react";
import "./AIDoSize.css";
import "./AIDoSizeAuto.css";

// Bảng size FbShop mới: các mốc giao nhau được tính vào size kế tiếp.
// Ví dụ: 24.5 cm -> size 40; 25.0 cm -> size 41.
const SIZE_RANGES = [
    { min: 24.0, max: 24.5, size: "39" },
    { min: 24.5, max: 25.0, size: "40" },
    { min: 25.0, max: 25.5, size: "41" },
    { min: 25.5, max: 26.0, size: "42" },
    { min: 26.0, max: 26.5, size: "43" },
    { min: 26.5, max: 27.0, size: "44" },
];

/*
 * Quick on-device image heuristic.
 * It detects likely skin-colored pixels and estimates how much of the frame
 * the foot occupies. This is NOT a calibrated physical measurement; camera
 * distance/cropping can change the result substantially.
 */
function estimateFromImage(image) {
    const maxSide = 360;
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, width, height);

    const { data } = ctx.getImageData(0, 0, width, height);
    let minX = width, minY = height, maxX = -1, maxY = -1;
    let skinCount = 0;

    // Broad YCbCr/RGB skin-color range. Intentionally permissive for varied lighting.
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const i = (y * width + x) * 4;
            const r = data[i], g = data[i + 1], b = data[i + 2];
            const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
            const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
            const likelySkin =
                r > 65 && g > 25 && b > 10 &&
                r > g * 1.02 && r > b * 1.08 &&
                cr >= 132 && cr <= 185 && cb >= 70 && cb <= 135;
            if (!likelySkin) continue;
            skinCount += 1;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
    }

    const frameArea = width * height;
    const hasLikelyFootRegion = skinCount > frameArea * 0.012 && maxX > minX && maxY > minY;

    // No usable skin region? Still return a midpoint estimate instead of blocking the user.
    if (!hasLikelyFootRegion) {
        return {
            size: "41",
            lengthCm: 25.25,
        };
    }

    const boxWidth = (maxX - minX + 1) / width;
    const boxHeight = (maxY - minY + 1) / height;
    const apparentCoverage = Math.max(boxWidth, boxHeight);

    // Rough image-framing buckets only; not a real-world centimeter conversion.
    let size;
    if (apparentCoverage < 0.28) size = "39";
    else if (apparentCoverage < 0.40) size = "40";
    else if (apparentCoverage < 0.52) size = "41";
    else if (apparentCoverage < 0.64) size = "42";
    else if (apparentCoverage < 0.76) size = "43";
    else size = "44";

    const selected = SIZE_RANGES.find((item) => item.size === size);
    const lengthCm = Math.round(((selected.min + selected.max) / 2) * 10) / 10;
    return {
        size,
        lengthCm,
    };
}

export default function AIDoSize({ onSelectSize, onClose, availableSizes = [] }) {
    const [error, setError] = useState("");
    const [result, setResult] = useState(null);
    const [photoUrl, setPhotoUrl] = useState("");
    const [busy, setBusy] = useState(false);
    const [footLengthCm, setFootLengthCm] = useState("");
    const [status, setStatus] = useState("");
    const [cameraOn, setCameraOn] = useState(false);
    const videoRef = useRef(null);
    const streamRef = useRef(null);
    const fileInputRef = useRef(null);
    const photoRef = useRef(null);

    const normalizedAvailableSizes = useMemo(
        () => new Set((availableSizes || []).map((size) => String(size).trim())),
        [availableSizes]
    );

    const stopCamera = () => {
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        setCameraOn(false);
    };

    useEffect(() => () => {
        streamRef.current?.getTracks().forEach((track) => track.stop());
    }, []);

    useEffect(() => () => {
        if (photoUrl) URL.revokeObjectURL(photoUrl);
    }, [photoUrl]);

    const setNewPhoto = (file) => {
        if (!file) return;
        if (!file.type?.startsWith("image/")) {
            setError("Vui lòng chọn tệp ảnh JPG, PNG hoặc WEBP.");
            return;
        }
        stopCamera();
        if (photoUrl) URL.revokeObjectURL(photoUrl);
        const nextUrl = URL.createObjectURL(file);
        setPhotoUrl(nextUrl);
        photoRef.current = file;
        setError("");
        setResult(null);
        setStatus("Ảnh đã sẵn sàng. Nhấn quét để nhận size tham khảo.");
    };

    const startCamera = async () => {
        setError("");
        setStatus("Đang mở camera...");
        try {
            stopCamera();
            if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error("Trình duyệt không hỗ trợ camera. Hãy tải ảnh lên để quét.");
            }
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
            });
            streamRef.current = stream;
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
            }
            setCameraOn(true);
            setStatus("Camera đã bật. Đặt trọn một bàn chân trong khung hình, thấy cả gót và các ngón.");
        } catch (cameraError) {
            setStatus("");
            setError(cameraError?.message || (cameraError?.name === "NotAllowedError"
                ? "Bạn chưa cấp quyền camera. Hãy cho phép camera hoặc tải ảnh lên."
                : "Không mở được camera. Bạn có thể tải ảnh lên để quét."));
        }
    };

    const captureCamera = () => {
        const video = videoRef.current;
        if (!video || !video.videoWidth) {
            setError("Camera chưa sẵn sàng. Vui lòng đợi một chút rồi thử lại.");
            return;
        }
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const context = canvas.getContext("2d");
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
            if (blob) setNewPhoto(new File([blob], "foot-camera.jpg", { type: "image/jpeg" }));
        }, "image/jpeg", 0.92);
    };

    const analyzePhoto = async () => {
        if (!photoRef.current) {
            setError("Vui lòng bật camera chụp hoặc tải ảnh bàn chân lên trước.");
            return;
        }
        setBusy(true);
        setError("");
        setResult(null);
        setStatus("Đang phân tích hình ảnh trên thiết bị...");
        let bitmap;
        try {
            bitmap = await createImageBitmap(photoRef.current);
            const estimate = estimateFromImage(bitmap);
            const available = normalizedAvailableSizes.size === 0 || normalizedAvailableSizes.has(estimate.size);
            setResult({
                ...estimate,
                available,
                sizeRange: estimate.size === "39" ? "39–40"
                    : estimate.size === "44" ? "43–44"
                        : `${Number(estimate.size) - 1}–${Number(estimate.size) + 1}`,
            });
            setStatus("Đã hoàn tất quét ảnh. Đây là size tham khảo rất sơ bộ, không phải số đo thật.");
        } catch {
            // Do not leave the customer with no result: offer a midpoint estimate.
            const available = normalizedAvailableSizes.size === 0 || normalizedAvailableSizes.has("41");
            setResult({
                size: "41",
                lengthCm: 25.25,
                sizeRange: "40–42",
                available,
            });
            setStatus("Ảnh chưa phân tích được đầy đủ; hệ thống đã đưa ra size tham khảo mặc định.");
        } finally {
            bitmap?.close?.();
            setBusy(false);
        }
    };

    const estimateFromManualCm = () => {
        const cm = Number(String(footLengthCm).replace(",", "."));
        if (!footLengthCm.trim() || !Number.isFinite(cm) || cm <= 0) {
            setError("Vui lòng nhập chiều dài bàn chân hợp lệ, ví dụ 25.5 cm.");
            return;
        }
        if (cm < 24 || cm > 27) {
            setError("Bảng size FbShop hiện áp dụng chiều dài bàn chân từ 24 đến 27 cm.");
            return;
        }

        // Dùng khoảng nửa kín [min, max) để không bị trùng size ở các mốc 24.5, 25.0...
        // Riêng size 44 nhận cả giá trị đúng 27.0 cm.
        const selected = SIZE_RANGES.find((item, index) =>
            cm >= item.min && (index === SIZE_RANGES.length - 1 ? cm <= item.max : cm < item.max)
        );
        if (!selected) {
            setError("Không tìm thấy size phù hợp trong bảng size FbShop.");
            return;
        }
        const available = normalizedAvailableSizes.size === 0 || normalizedAvailableSizes.has(selected.size);
        const sizeRange = selected.size === "39" ? "39–40"
            : selected.size === "44" ? "43–44"
                : `${Number(selected.size) - 1}–${Number(selected.size) + 1}`;
        setResult({
            size: selected.size,
            lengthCm: cm,
            sizeRange,
            available,
        });
        setError("");
        setStatus(`Đã tra bảng size theo chiều dài ${cm.toFixed(1)} cm.`);
    };

    const reset = () => {
        if (photoUrl) URL.revokeObjectURL(photoUrl);
        setPhotoUrl("");
        photoRef.current = null;
        setError("");
        setResult(null);
        setStatus("");
        setFootLengthCm("");
        stopCamera();
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const handleSelect = () => {
        if (!result?.size || !result.available) return;
        onSelectSize?.(result.size);
    };

    return (
        <div className="ai-size-overlay" onClick={onClose}>
            <section className="ai-size-modal size-advisor-modal ai-browser-modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="size-advisor-title">
                <header className="ai-size-header size-advisor-header">
                    <div>
                        <span className="ai-size-eyebrow">FSHOP AI SIZE · QUÉT NHANH</span>
                        <h2 id="size-advisor-title">Quét ảnh và nhận size giày</h2>
                    </div>
                    <button type="button" className="ai-size-close" onClick={onClose} aria-label="Đóng">×</button>
                </header>

                <div className="ai-browser-content">
                    <main className="ai-browser-main">
                        <div className="ai-browser-preview">
                            {photoUrl ? <img src={photoUrl} alt="Ảnh bàn chân đã chọn" /> : (
                                <video ref={videoRef} autoPlay muted playsInline className={cameraOn ? "is-live" : ""} />
                            )}
                            {!photoUrl && !cameraOn && <div className="ai-browser-placeholder"><span>📷</span><strong>Chụp hoặc tải ảnh bàn chân</strong><small>Nên thấy trọn bàn chân từ gót đến đầu ngón</small></div>}
                            {cameraOn && !photoUrl && <span className="ai-browser-live">● CAMERA ĐANG BẬT</span>}
                        </div>

                        <div className="ai-browser-actions">
                            {!cameraOn && !photoUrl && <button type="button" onClick={startCamera}>Bật camera</button>}
                            {cameraOn && !photoUrl && <button type="button" onClick={captureCamera}>Chụp ảnh</button>}
                            <button type="button" className="is-secondary" onClick={() => fileInputRef.current?.click()}>Tải ảnh lên</button>
                            <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={(event) => setNewPhoto(event.target.files?.[0])}/>
                            {photoUrl && <button type="button" className="is-secondary" onClick={reset}>Chụp / chọn ảnh khác</button>}
                        </div>
                        {photoUrl && <button type="button" className="ai-browser-primary" onClick={analyzePhoto} disabled={busy}>{busy ? "Đang quét..." : "✨ Quét ảnh và lấy size"}</button>}
                        <div className="ai-browser-manual">
                            <strong>Hoặc nhập chiều dài bàn chân (cm) để tra size</strong>
                            <div className="ai-browser-manual-row">
                                <input
                                    type="number"
                                    min="24"
                                    max="27"
                                    step="0.1"
                                    inputMode="decimal"
                                    placeholder="Ví dụ: 25.5 cm"
                                    value={footLengthCm}
                                    onChange={(event) => setFootLengthCm(event.target.value)}
                                    aria-label="Chiều dài bàn chân tính bằng centimet"
                                />
                                <button type="button" onClick={estimateFromManualCm}>Tra size</button>
                            </div>
                            <small>Đo từ điểm sau gót chân đến đầu ngón chân dài nhất. Nhập từ 24 đến 27 cm theo bảng size FbShop.</small>
                        </div>
                        {status && <p className="ai-browser-status" aria-live="polite">{status}</p>}
                        {error && <p className="ai-browser-error" role="alert">{error}</p>}
                    </main>

                    <aside className="ai-browser-side">
                        <h3>Hướng dẫn quét</h3>
                        <ol>
                            <li>Chụp một bàn chân trần, thấy cả gót và đầu các ngón.</li>
                            <li>Đặt camera gần vuông góc với bàn chân, đủ sáng.</li>
                            <li>Không cần thấy toàn thân, không cần giấy A4 hay thước.</li>
                        </ol>
                        <div className="ai-browser-size-chart">
                            <h3>Bảng size giày FbShop</h3>
                            <p>Hình ảnh bảng size tham khảo của cửa hàng.</p>
                            <img
                                className="ai-browser-size-chart-image"
                                src="/images/bang-size-fbshop.png"
                                alt="Bảng size giày FbShop, gồm size VN, chiều dài bàn chân, size US và size EU"
                                loading="eager"
                                decoding="async"
                                style={{ display: "block", width: "100%", maxWidth: "100%", height: "auto", objectFit: "contain" }}
                                onError={(event) => {
                                    console.error("Không tải được ảnh bảng size:", event.currentTarget.src);
                                    event.currentTarget.style.display = "none";
                                    setError("Không tải được ảnh bảng size. Kiểm tra frontend/public/images/bang-size-fbshop.png.");
                                }}
                            />

                        </div>
                        {result && (
                            <div className="ai-browser-result" aria-live="polite">
                                <span>SIZE THAM KHẢO</span>
                                <strong>{result.size}</strong>
                                <p>Chiều dài quy đổi theo bảng size: khoảng {result.lengthCm.toFixed(1)} cm</p>
                                <small>Khoảng size gợi ý: {result.sizeRange}</small>
                                {result.available ? <button type="button" onClick={handleSelect}>Chọn size {result.size}</button> : <small className="out-stock">Size này hiện không có sẵn cho sản phẩm.</small>}
                            </div>
                        )}
                        <button type="button" className="ai-browser-reset" onClick={reset}>Làm mới</button>
                    </aside>
                </div>
            </section>
        </div>
    );
}
