package com.example.bangiay.service;

import com.example.bangiay.entity.*;
import com.example.bangiay.repository.*;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.time.LocalDateTime;
import java.util.*;

@Service
@RequiredArgsConstructor
public class SanPhamService {

    private final SanPhamRepository sanPhamRepository;
    private final SanPhamChiTietRepository sanPhamChiTietRepository;
    private final KichCoRepository kichCoRepository;
    private final MauSacRepository mauSacRepository;
    private final DanhMucRepository danhMucRepository;
    private final ThuongHieuRepository thuongHieuRepository;
    private final ObjectMapper objectMapper;

    @Transactional(readOnly = true)
    public List<SanPham> getAll() {
        // 1 truy vấn JOIN danh mục + thương hiệu thay vì 1 + N truy vấn.
        return sanPhamRepository.findAllWithRelations();
    }

    /**
     * Danh sách sản phẩm kèm biến thể cho trang bán hàng — thay cho việc FE gọi /san-pham và
     * /san-pham-chi-tiet rồi tự ghép. Mỗi biến thể KHÔNG lặp lại toàn bộ sản phẩm cha
     * (chỉ còn {id}) nên dung lượng JSON giảm rất nhiều; chỉ tốn 2 truy vấn SQL.
     */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> getAllKemBienThe() {
        List<SanPham> sanPhams = sanPhamRepository.findAllWithRelations();
        List<SanPhamChiTiet> variants = sanPhamChiTietRepository.findAllLite();

        Map<Long, List<Map<String, Object>>> theoSanPham = new HashMap<>();
        for (SanPhamChiTiet v : variants) {
            if (v.getSanPham() == null || v.getSanPham().getId() == null) continue;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", v.getId());
            Map<String, Object> cha = new LinkedHashMap<>();
            cha.put("id", v.getSanPham().getId());
            m.put("sanPham", cha);
            m.put("kichCo", v.getKichCo());
            m.put("mauSac", v.getMauSac());
            m.put("maSku", v.getMaSku());
            m.put("giaBan", v.getGiaBan());
            m.put("soLuongTon", v.getSoLuongTon());
            m.put("trangThai", v.getTrangThai());
            m.put("ngayTao", v.getNgayTao());
            m.put("ngayCapNhat", v.getNgayCapNhat());
            theoSanPham.computeIfAbsent(v.getSanPham().getId(), k -> new ArrayList<>()).add(m);
        }

        List<Map<String, Object>> ketQua = new ArrayList<>(sanPhams.size());
        for (SanPham sp : sanPhams) {
            Map<String, Object> m = objectMapper.convertValue(sp, new TypeReference<LinkedHashMap<String, Object>>() {});
            m.put("chiTiets", theoSanPham.getOrDefault(sp.getId(), new ArrayList<>()));
            ketQua.add(m);
        }
        return ketQua;
    }

    public SanPham getById(Long id) {
        return sanPhamRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy sản phẩm"));
    }

    /** Mã xem trước cho form; khi lưu Backend luôn sinh lại để tránh trùng khi nhiều người thao tác. */
    public String xemMaSanPhamTiepTheo() {
        return taoMaSanPhamMoi();
    }

    private String taoMaSanPhamMoi() {
        // Chỉ lấy giá trị số lớn nhất từ database, tránh findAll() và xử lý toàn bộ
        // danh sách sản phẩm trong bộ nhớ mỗi lần mở form/thêm sản phẩm.
        long max = sanPhamRepository.findMaxMaSanPhamNumber();
        String candidate;
        do {
            max++;
            candidate = String.format("N%02d", max);
        } while (sanPhamRepository.existsByMaSanPham(candidate));
        return candidate;
    }

    @Transactional
    public SanPham save(SanPham request) {
        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu sản phẩm không hợp lệ.");
        }
        if (request.getTenSanPham() == null || request.getTenSanPham().isBlank()) {
            throw new IllegalArgumentException("Vui lòng nhập tên sản phẩm.");
        }
        if (request.getDanhMuc() == null || request.getDanhMuc().getId() == null) {
            throw new IllegalArgumentException("Vui lòng chọn danh mục sản phẩm.");
        }
        if (request.getThuongHieu() == null || request.getThuongHieu().getId() == null) {
            throw new IllegalArgumentException("Vui lòng chọn thương hiệu sản phẩm.");
        }

        // Lấy quan hệ từ DB, không lưu trực tiếp object chỉ có ID nhận từ JSON.
        DanhMuc danhMuc = danhMucRepository.findById(request.getDanhMuc().getId())
                .orElseThrow(() -> new IllegalArgumentException("Danh mục được chọn không tồn tại."));
        ThuongHieu thuongHieu = thuongHieuRepository.findById(request.getThuongHieu().getId())
                .orElseThrow(() -> new IllegalArgumentException("Thương hiệu được chọn không tồn tại."));

        SanPham entity;
        if (request.getId() == null) {
            entity = request;
            // Mã sản phẩm khi tạo mới vẫn do hệ thống tự sinh.
            entity.setMaSanPham(taoMaSanPhamMoi());
            entity.setNgayTao(LocalDateTime.now());
            if (entity.getTrangThai() == null || entity.getTrangThai().isBlank()) {
                entity.setTrangThai("HOAT_DONG");
            }
        } else {
            entity = sanPhamRepository.findById(request.getId())
                    .orElseThrow(() -> new IllegalArgumentException("Không tìm thấy sản phẩm cần cập nhật."));

            String maSanPhamMoi = request.getMaSanPham() == null
                    ? "" : request.getMaSanPham().trim();
            if (maSanPhamMoi.isBlank()) {
                throw new IllegalArgumentException("Vui lòng nhập mã sản phẩm.");
            }
            if (sanPhamRepository.existsByMaSanPhamAndIdNot(maSanPhamMoi, request.getId())) {
                throw new IllegalArgumentException("Mã sản phẩm đã tồn tại. Vui lòng nhập mã khác.");
            }

            entity.setMaSanPham(maSanPhamMoi);
            entity.setTenSanPham(request.getTenSanPham().trim());
            entity.setChatLieu(request.getChatLieu());
            entity.setKieuDang(request.getKieuDang());
            entity.setXuatXu(request.getXuatXu());
            entity.setMoTa(request.getMoTa());
            entity.setHinhAnh(request.getHinhAnh());
            if (request.getTrangThai() != null && !request.getTrangThai().isBlank()) {
                entity.setTrangThai(request.getTrangThai());
            }
            // Giữ nguyên ngày tạo; mã sản phẩm được phép thay đổi khi chỉnh sửa.
        }

        entity.setTenSanPham(entity.getTenSanPham().trim());
        entity.setDanhMuc(danhMuc);
        entity.setThuongHieu(thuongHieu);
        return sanPhamRepository.save(entity);
    }

    /**
     * Xóa mềm sản phẩm:
     * - Không xóa bản ghi sản phẩm khỏi database.
     * - Không xóa các biến thể để giữ liên kết với hóa đơn và lịch sử kho.
     * - Chuyển trạng thái sản phẩm thành DA_XOA và biến thể thành INACTIVE.
     */
    @Transactional
    public void delete(Long id) {
        SanPham sanPham = getById(id);

        // Đánh dấu sản phẩm đã xóa, không xóa vật lý khỏi database.
        sanPham.setTrangThai("DA_XOA");
        sanPhamRepository.save(sanPham);

        // Ẩn các biến thể nhưng vẫn giữ bản ghi để bảo toàn dữ liệu lịch sử.
        List<SanPhamChiTiet> variants =
                sanPhamChiTietRepository.findBySanPham_Id(id);

        LocalDateTime now = LocalDateTime.now();
        for (SanPhamChiTiet variant : variants) {
            variant.setTrangThai("INACTIVE");
            variant.setNgayCapNhat(now);
        }

        if (!variants.isEmpty()) {
            sanPhamChiTietRepository.saveAll(variants);
        }
    }

    public List<SanPhamChiTiet> getAllChiTiet() {
        return sanPhamChiTietRepository.findAllWithRelations();
    }

    public List<SanPhamChiTiet> getChiTietBySanPhamId(Long sanPhamId) {
        return sanPhamChiTietRepository.findBySanPham_Id(sanPhamId);
    }

    public SanPhamChiTiet getChiTietById(Long id) {
        return sanPhamChiTietRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy sản phẩm chi tiết"));
    }

    /**
     * Lưu biến thể bằng các entity đang được quản lý bởi JPA.
     * Không gán trực tiếp object {id: ...} nhận từ JSON vì có thể gây lỗi
     * detached/transient entity khi persist biến thể mới.
     */
    @Transactional
    public SanPhamChiTiet saveChiTiet(SanPhamChiTiet request) {
        if (request == null) {
            throw new IllegalArgumentException("Dữ liệu biến thể không hợp lệ.");
        }
        if (request.getSanPham() == null || request.getSanPham().getId() == null) {
            throw new IllegalArgumentException("Vui lòng chọn sản phẩm cho biến thể.");
        }
        if (request.getKichCo() == null || request.getKichCo().getId() == null) {
            throw new IllegalArgumentException("Vui lòng chọn kích cỡ cho biến thể.");
        }
        if (request.getMauSac() == null || request.getMauSac().getId() == null) {
            throw new IllegalArgumentException("Vui lòng chọn màu sắc cho biến thể.");
        }

        SanPham sanPham = sanPhamRepository.findById(request.getSanPham().getId())
                .orElseThrow(() -> new IllegalArgumentException("Sản phẩm được chọn không tồn tại."));
        KichCo kichCo = kichCoRepository.findById(request.getKichCo().getId())
                .orElseThrow(() -> new IllegalArgumentException("Kích cỡ được chọn không tồn tại."));
        MauSac mauSac = mauSacRepository.findById(request.getMauSac().getId())
                .orElseThrow(() -> new IllegalArgumentException("Màu sắc được chọn không tồn tại."));

        BigDecimal giaBan = request.getGiaBan();
        if (giaBan == null || giaBan.compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("Giá bán biến thể phải lớn hơn 0.");
        }

        SanPhamChiTiet current = null;
        if (request.getId() != null) {
            current = sanPhamChiTietRepository.findById(request.getId())
                    .orElseThrow(() -> new IllegalArgumentException("Biến thể cần cập nhật không tồn tại."));
        }

        boolean trungToHop = current == null
                ? sanPhamChiTietRepository.existsBySanPham_IdAndKichCo_IdAndMauSac_Id(
                sanPham.getId(), kichCo.getId(), mauSac.getId())
                : sanPhamChiTietRepository.existsBySanPham_IdAndKichCo_IdAndMauSac_IdAndIdNot(
                sanPham.getId(), kichCo.getId(), mauSac.getId(), current.getId());
        if (trungToHop) {
            throw new IllegalArgumentException(
                    "Biến thể bị trùng: sản phẩm " + sanPham.getMaSanPham()
                            + " (" + sanPham.getTenSanPham() + "), size "
                            + kichCo.getTenKichCo() + ", màu " + mauSac.getTenMau()
                            + " đã tồn tại. Hãy chọn size hoặc màu khác.");
        }

        String maSku = request.getMaSku() == null ? "" : request.getMaSku().trim();
        if (maSku.isBlank()) {
            maSku = taoMaSku(sanPham, kichCo, mauSac);
        }
        boolean trungSku = current == null
                ? sanPhamChiTietRepository.existsByMaSku(maSku)
                : sanPhamChiTietRepository.existsByMaSkuAndIdNot(maSku, current.getId());
        if (trungSku) {
            throw new IllegalArgumentException("Mã SKU đã tồn tại: " + maSku
                    + ". Vui lòng kiểm tra lại mã sản phẩm, size và màu sắc.");
        }

        LocalDateTime now = LocalDateTime.now();
        SanPhamChiTiet entity = current == null ? new SanPhamChiTiet() : current;
        entity.setSanPham(sanPham);
        entity.setKichCo(kichCo);
        entity.setMauSac(mauSac);
        entity.setMaSku(maSku);
        entity.setGiaBan(giaBan);

        // Tồn kho chỉ thay đổi qua phiếu nhập/xuất trong module Kho hàng.
        if (current == null) {
            entity.setSoLuongTon(0);
            entity.setNgayTao(now);
        } else {
            entity.setSoLuongTon(current.getSoLuongTon() == null ? 0 : current.getSoLuongTon());
            entity.setNgayTao(current.getNgayTao());
        }

        entity.setTrangThai(request.getTrangThai() == null || request.getTrangThai().isBlank()
                ? (current == null ? "HOAT_DONG" : current.getTrangThai())
                : request.getTrangThai());
        entity.setNgayCapNhat(now);

        return sanPhamChiTietRepository.save(entity);
    }

    private String taoMaSku(SanPham sanPham, KichCo kichCo, MauSac mauSac) {
        return clean(sanPham.getMaSanPham()) + "-"
                + clean(kichCo.getTenKichCo()) + "-"
                + clean(mauSac.getTenMau());
    }

    private String clean(String value) {
        String normalized = Normalizer.normalize(
                        value == null ? "" : value,
                        Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D');

        String result = normalized.replaceAll("[^a-zA-Z0-9]+", "-")
                .replaceAll("^-|-$", "")
                .toUpperCase(Locale.ROOT);

        return result.isBlank() ? "NA" : result;
    }

    @Transactional
    public void deleteChiTiet(Long id) {
        SanPhamChiTiet spct = sanPhamChiTietRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy sản phẩm chi tiết"));

        spct.setTrangThai("INACTIVE");
        spct.setNgayCapNhat(LocalDateTime.now());
        sanPhamChiTietRepository.save(spct);
    }
}
