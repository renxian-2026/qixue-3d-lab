package com.qixue.lab;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.HashMap;
import java.util.Map;

/** 健康检查：前端据此判断后端是否在线（决定走 API 模式还是离线模式）。 */
@RestController
public class HealthController {

    private final JdbcTemplate jdbc;

    public HealthController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/api/health")
    public Map<String, Object> health() {
        Map<String, Object> m = new HashMap<>();
        m.put("ok", true);
        m.put("app", "qixue3d");
        try {
            jdbc.queryForObject("SELECT 1", Integer.class);
            m.put("db", "up");
        } catch (Exception e) {
            m.put("db", "down");
        }
        return m;
    }
}
