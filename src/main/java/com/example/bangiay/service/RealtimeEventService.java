package com.example.bangiay.service;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Trung tâm đẩy sự kiện "dữ liệu đã thay đổi" tới mọi trình duyệt đang mở (SSE).
 * Sự kiện CHỈ mang tên chủ đề (vd "hoa-don", "san-pham"), không mang dữ liệu;
 * trình duyệt nhận được sẽ tự gọi lại API cần thiết -> không lộ dữ liệu, không cần load lại trang.
 * Các sự kiện đến dồn dập được gộp trong {@link #GOP_MS} ms để không dội DB.
 */
@Service
public class RealtimeEventService {

    private static final long GOP_MS = 150;

    private final List<SseEmitter> emitters = new CopyOnWriteArrayList<>();
    private final Set<String> choGui = new LinkedHashSet<>();
    private String originCho = null;   // null = chưa có; "" = nhiều nguồn khác nhau
    private boolean daHenGio = false;

    private final ScheduledExecutorService scheduler =
            Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "realtime-sse");
                t.setDaemon(true);
                return t;
            });

    @PostConstruct
    void batDau() {
        scheduler.scheduleAtFixedRate(
                () -> gui(SseEmitter.event().comment("ping")), 20, 20, TimeUnit.SECONDS);
    }

    @PreDestroy
    void dung() {
        scheduler.shutdownNow();
        for (SseEmitter e : emitters) {
            try { e.complete(); } catch (Exception ignored) { /* bỏ qua */ }
        }
        emitters.clear();
    }

    public SseEmitter dangKy() {
        SseEmitter emitter = new SseEmitter(0L);
        emitters.add(emitter);
        emitter.onCompletion(() -> emitters.remove(emitter));
        emitter.onTimeout(() -> emitters.remove(emitter));
        emitter.onError(e -> emitters.remove(emitter));
        try {
            emitter.send(SseEmitter.event().name("connected").data("ok"));
        } catch (IOException e) {
            emitters.remove(emitter);
        }
        return emitter;
    }

    /** Phát sự kiện (có gộp). origin = mã tab đã gây ra thay đổi (có thể null). */
    public void phat(Collection<String> topics, String origin) {
        if (topics == null || topics.isEmpty()) return;
        synchronized (this) {
            choGui.addAll(topics);
            String o = origin == null ? "" : origin;
            if (originCho == null) originCho = o;
            else if (!originCho.equals(o)) originCho = "";
            if (!daHenGio) {
                daHenGio = true;
                scheduler.schedule(this::guiGop, GOP_MS, TimeUnit.MILLISECONDS);
            }
        }
    }

    public void phat(String... topics) {
        phat(List.of(topics), null);
    }

    private void guiGop() {
        Set<String> topics;
        String origin;
        synchronized (this) {
            topics = new LinkedHashSet<>(choGui);
            origin = originCho == null ? "" : originCho;
            choGui.clear();
            originCho = null;
            daHenGio = false;
        }
        StringBuilder sb = new StringBuilder("{\"topics\":[");
        boolean dau = true;
        for (String t : topics) {
            if (!dau) sb.append(',');
            sb.append('"').append(t.replaceAll("[^A-Za-z0-9_-]", "")).append('"');
            dau = false;
        }
        sb.append("],\"origin\":\"").append(origin.replaceAll("[^A-Za-z0-9_-]", "")).append("\"}");
        gui(SseEmitter.event().name("data-changed").data(sb.toString()));
    }

    private void gui(SseEmitter.SseEventBuilder event) {
        for (SseEmitter emitter : emitters) {
            try {
                emitter.send(event);
            } catch (Exception e) {
                emitters.remove(emitter);
            }
        }
    }
}
