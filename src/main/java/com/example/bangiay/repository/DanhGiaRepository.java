package com.example.bangiay.repository;

import com.example.bangiay.entity.DanhGia;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.List;

public interface DanhGiaRepository extends JpaRepository<DanhGia, Long> {

    List<DanhGia> findBySanPham_IdAndTrangThaiOrderByNgayTaoDesc(Long sanPhamId, String trangThai);

    List<DanhGia> findByChiTietHoaDon_HoaDon_Id(Long hoaDonId);

    boolean existsByChiTietHoaDon_Id(Long chiTietHoaDonId);

    /** [sanPhamId, điểm trung bình, số lượt] của các đánh giá đang hiển thị */
    @Query("select d.sanPham.id, avg(d.soSao), count(d) from DanhGia d "
            + "where d.trangThai = 'HIEN' group by d.sanPham.id")
    List<Object[]> thongKeTheoSanPham();

    /** Toàn bộ đánh giá (mới nhất trước) kèm sản phẩm, khách, tài khoản, hóa đơn - dùng cho trang admin */
    @Query("select d from DanhGia d "
            + "join fetch d.sanPham "
            + "left join fetch d.khachHang kh "
            + "left join fetch kh.taiKhoan "
            + "join fetch d.chiTietHoaDon ct "
            + "join fetch ct.hoaDon "
            + "left join fetch ct.sanPhamChiTiet "
            + "order by d.ngayTao desc")
    List<DanhGia> findAllForAdmin();
}
