package com.example.bangiay.repository;

import com.example.bangiay.entity.HoaDon;
import com.example.bangiay.entity.ThanhToan;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import org.springframework.data.domain.Sort;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

public interface HoaDonRepository extends JpaRepository<HoaDon, Long>, JpaSpecificationExecutor<HoaDon> {


    /**
     * Danh sach hoa don cho man quan tri: tai san cac quan he duoc hien thi
     * trong bang, tranh truy van lazy lap lai cho tung hoa don.
     */
    @EntityGraph(type = EntityGraph.EntityGraphType.LOAD, attributePaths = {
            "khachHang", "khachHang.taiKhoan",
            "khachHangQuay",
            "nhanVien", "nhanVien.taiKhoan",
            "diaChi", "voucher", "voucherFreeship"
    })
    @Query("SELECT h FROM HoaDon h ORDER BY h.ngayLap DESC, h.id DESC")
    List<HoaDon> findAllForAdmin();

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select h from HoaDon h where h.id = :id")
    Optional<HoaDon> findByIdForUpdate(@Param("id") Long id);

    Optional<HoaDon> findByMaHoaDon(String maHoaDon);

    boolean existsByMaHoaDon(String maHoaDon);

    List<HoaDon> findByKhachHang_Id(Long khachHangId);

    // Dong bo tang dan: chi lay hoa don moi tao hoac duoc cap nhat sau moc thoi gian.
    @Query("SELECT h FROM HoaDon h WHERE h.khachHang.id = :khachHangId " +
            "AND ((h.ngayCapNhat IS NOT NULL AND h.ngayCapNhat > :since) " +
            "OR (h.ngayLap IS NOT NULL AND h.ngayLap > :since)) " +
            "ORDER BY h.ngayLap DESC, h.id DESC")
    List<HoaDon> findUpdatedByKhachHangSince(
            @Param("khachHangId") Long khachHangId,
            @Param("since") LocalDateTime since);

    List<HoaDon> findByNhanVien_Id(Long nhanVienId);

    List<HoaDon> findByTrangThai(String trangThai);

    // Đơn online chờ xác nhận đã quá hạn thanh toán.
    List<HoaDon> findByLoaiHoaDonAndTrangThaiAndNgayLapBefore(
            String loaiHoaDon, String trangThai, LocalDateTime mocThoiGian);

    List<HoaDon> findByLoaiHoaDon(String loaiHoaDon);

    // Hóa đơn gần nhất có cùng SĐT người mua và đã có tên (để tự điền tên)
    Optional<HoaDon> findFirstBySoDienThoaiKhachAndTenKhachIsNotNullOrderByNgayLapDesc(
            String soDienThoaiKhach);

    // Đơn đã giao nhưng khách chưa xác nhận nhận hàng, cập nhật trước mốc thời gian
    List<HoaDon> findByTrangThaiAndNgayNhanHangIsNullAndNgayCapNhatBefore(
            String trangThai, LocalDateTime mocThoiGian);

    // Kiểm tra khách đã dùng voucher này chưa
    boolean existsByKhachHang_IdAndVoucher_Id(Long khachHangId, Long voucherId);

    /**
     * Tổng chi tiêu của khách hàng theo các trạng thái được phép tính.
     * Dùng tổng tiền trên hóa đơn; trả về 0 nếu khách chưa có hóa đơn phù hợp.
     */
    @Query("""
            SELECT COALESCE(SUM(h.tongThanhToan), 0)
            FROM HoaDon h
            WHERE h.khachHang.id = :khachHangId
              AND h.trangThai IN :trangThai
            """)
    BigDecimal tongChiTieuKhachHang(
            @Param("khachHangId") Long khachHangId,
            @Param("trangThai") List<String> trangThai
    );

    /**
     * EntityGraph giúp tải sẵn thông tin khách hàng cần cho báo cáo,
     * tránh truy vấn lặp khi tạo Excel.
     */
    @Override
    @EntityGraph(type = EntityGraph.EntityGraphType.LOAD, attributePaths = {"khachHang", "khachHangQuay", "diaChi"})
    List<HoaDon> findAll(Specification<HoaDon> specification, Sort sort);

    /**
     * Truy vấn động cho Excel: chỉ thêm điều kiện khi bộ lọc có giá trị.
     * Không dùng mẫu ":param IS NULL" vì PostgreSQL có thể không suy luận
     * được kiểu dữ liệu của tham số null (SQLSTATE 42P18).
     */
    default List<HoaDon> findForDashboardExport(
            LocalDateTime start,
            LocalDateTime end,
            String status,
            String orderType,
            String paymentMethod
    ) {
        final String normalizedStatus = normalizeFilter(status);
        final String normalizedOrderType = normalizeFilter(orderType);
        final String normalizedPaymentMethod = normalizeFilter(paymentMethod);

        Specification<HoaDon> specification = (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();

            Expression<LocalDateTime> orderDate = cb.coalesce(
                    root.<LocalDateTime>get("ngayLap"),
                    root.<LocalDateTime>get("ngayCapNhat")
            );
            query.orderBy(cb.desc(orderDate));

            if (start != null) {
                predicates.add(cb.greaterThanOrEqualTo(orderDate, start));
            }
            if (end != null) {
                predicates.add(cb.lessThan(orderDate, end));
            }
            if (normalizedStatus != null) {
                predicates.add(cb.equal(
                        cb.upper(cb.trim(root.<String>get("trangThai"))),
                        normalizedStatus
                ));
            }
            if (normalizedOrderType != null) {
                predicates.add(cb.equal(
                        cb.upper(cb.trim(root.<String>get("loaiHoaDon"))),
                        normalizedOrderType
                ));
            }
            if (normalizedPaymentMethod != null) {
                Subquery<Long> paymentQuery = query.subquery(Long.class);
                Root<ThanhToan> payment = paymentQuery.from(ThanhToan.class);
                paymentQuery.select(payment.<Long>get("id"));
                paymentQuery.where(
                        cb.equal(payment.get("hoaDon"), root),
                        cb.equal(
                                cb.upper(cb.trim(payment.<String>get("phuongThuc"))),
                                normalizedPaymentMethod
                        )
                );
                predicates.add(cb.exists(paymentQuery));
            }

            return cb.and(predicates.toArray(new Predicate[0]));
        };

        return findAll(specification, Sort.unsorted());
    }

    private static String normalizeFilter(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        return value.trim().toUpperCase(Locale.ROOT);
    }
}
