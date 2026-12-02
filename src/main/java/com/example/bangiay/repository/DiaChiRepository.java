package com.example.bangiay.repository;

import com.example.bangiay.entity.DiaChi;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface DiaChiRepository extends JpaRepository<DiaChi, Long> {

    List<DiaChi> findByKhachHang_Id(Long khachHangId);

    /**
     * Địa chỉ khách thực sự đã lưu (sổ địa chỉ).
     * Mỗi đơn hàng online tạo một bản sao dia_chi riêng gắn vào hoa_don -> loại các bản sao đó ra,
     * nếu không danh sách địa chỉ sẽ lặp lại theo số đơn đã đặt.
     */
    @Query("select d from DiaChi d where d.khachHang.id = :khId " +
           "and not exists (select 1 from HoaDon h where h.diaChi = d) " +
           "order by d.macDinh desc, d.id desc")
    List<DiaChi> findSoDiaChi(@Param("khId") Long khachHangId);

    @Query("select count(h) > 0 from HoaDon h where h.diaChi.id = :id")
    boolean daGanHoaDon(@Param("id") Long id);
}
