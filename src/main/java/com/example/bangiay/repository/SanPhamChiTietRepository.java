package com.example.bangiay.repository;

import com.example.bangiay.entity.SanPhamChiTiet;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface SanPhamChiTietRepository extends JpaRepository<SanPhamChiTiet, Long> {

    @EntityGraph(type = EntityGraph.EntityGraphType.LOAD, attributePaths = {"sanPham", "sanPham.thuongHieu", "sanPham.danhMuc", "mauSac", "kichCo"})
    @Query("select variant from SanPhamChiTiet variant")
    List<SanPhamChiTiet> findAllWithRelations();

    /**
     * Bản "nhẹ" cho trang bán hàng: chỉ join màu + size. Sản phẩm đã được nạp bởi truy vấn
     * SanPhamRepository.findAllWithRelations() trong cùng transaction nên không phát sinh thêm SQL.
     */
    @EntityGraph(type = EntityGraph.EntityGraphType.LOAD, attributePaths = {"mauSac", "kichCo"})
    @Query("select variant from SanPhamChiTiet variant order by variant.id")
    List<SanPhamChiTiet> findAllLite();

    @Query("select variant.sanPham.id, coalesce(sum(variant.soLuongTon), 0L) " +
            "from SanPhamChiTiet variant where variant.sanPham is not null group by variant.sanPham.id")
    List<Object[]> sumInventoryByProduct();

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select spct from SanPhamChiTiet spct where spct.id = :id")
    Optional<SanPhamChiTiet> findByIdForUpdate(@Param("id") Long id);

    List<SanPhamChiTiet> findBySanPham_Id(Long sanPhamId);

    List<SanPhamChiTiet> findByKichCo_Id(Long kichCoId);

    List<SanPhamChiTiet> findByMauSac_Id(Long mauSacId);

    boolean existsByMauSac_Id(Long mauSacId);

    Optional<SanPhamChiTiet> findByMaSku(String maSku);

    boolean existsByMaSku(String maSku);

    boolean existsByMaSkuAndIdNot(String maSku, Long id);

    boolean existsBySanPham_IdAndKichCo_IdAndMauSac_Id(
            Long sanPhamId, Long kichCoId, Long mauSacId
    );

    boolean existsBySanPham_IdAndKichCo_IdAndMauSac_IdAndIdNot(
            Long sanPhamId, Long kichCoId, Long mauSacId, Long id
    );
}
