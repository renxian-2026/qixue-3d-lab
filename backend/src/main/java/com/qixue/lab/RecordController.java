package com.qixue.lab;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** 学习记录：课件埋点上报、我的记录、教师学情聚合。 */
@RestController
@RequestMapping("/api/records")
public class RecordController {

    private final JdbcTemplate jdbc;

    public RecordController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * 埋点上报：slug+title+visits（打开课件时）或 slug+title+seconds（5 秒心跳）。
     * UPSERT 到当前登录学生名下。
     */
    @PostMapping("/beat")
    public Map<String, Object> beat(@RequestAttribute("uid") long uid, @RequestBody Map<String, Object> body) {
        String slug = String.valueOf(body.getOrDefault("slug", "")).trim();
        String title = String.valueOf(body.getOrDefault("title", "")).trim();
        if (slug.isEmpty() || title.isEmpty()) return AuthService.error("参数缺失");
        if (slug.length() > 64 || title.length() > 128) return AuthService.error("参数过长");
        long now = System.currentTimeMillis();

        Integer visits = 0;
        Integer seconds = 0;
        Object v = body.get("visits");
        Object s = body.get("seconds");
        if (v instanceof Number n) visits = n.intValue();
        if (s instanceof Number n) seconds = n.intValue();

        jdbc.update("""
                INSERT INTO records (uid, slug, title, visits, seconds, first_at, last_at)
                VALUES (?,?,?,GREATEST(?,0),GREATEST(?,0),?,?)
                ON DUPLICATE KEY UPDATE
                  title=VALUES(title),
                  visits=visits+VALUES(visits),
                  seconds=seconds+VALUES(seconds),
                  last_at=VALUES(last_at)
                """, uid, slug, title, visits, seconds, now, now);

        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        return resp;
    }

    /** 我的全部学习记录。 */
    @GetMapping("/me")
    public Map<String, Object> mine(@RequestAttribute("uid") long uid) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT slug, title, visits, seconds, first_at, last_at FROM records WHERE uid=? ORDER BY last_at DESC", uid);
        List<Map<String, Object>> courses = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new HashMap<>();
            m.put("slug", r.get("slug"));
            m.put("title", r.get("title"));
            m.put("visits", ((Number) r.get("visits")).intValue());
            m.put("seconds", ((Number) r.get("seconds")).intValue());
            m.put("firstAt", ((Number) r.get("first_at")).longValue());
            m.put("lastAt", ((Number) r.get("last_at")).longValue());
            courses.add(m);
        }
        Map<String, Object> resp = new HashMap<>();
        resp.put("courses", courses);
        return resp;
    }

    /** 清空我的记录。 */
    @DeleteMapping("/me")
    public Map<String, Object> clearMine(@RequestAttribute("uid") long uid) {
        jdbc.update("DELETE FROM records WHERE uid=?", uid);
        Map<String, Object> resp = new HashMap<>();
        resp.put("ok", true);
        return resp;
    }

    /**
     * 教师学情：我所有班级成员的学习记录聚合。
     * 返回 students（每人：姓名/学号/课程数/时长/最近学习）与 courses（每课：学习人次/总时长/最近学习）。
     */
    @GetMapping("/teacher/stats")
    public Map<String, Object> teacherStats(@RequestAttribute("uid") long uid) {
        String role = jdbc.queryForObject("SELECT role FROM users WHERE uid=?", String.class, uid);
        if (!"teacher".equals(role)) throw new SecurityException("仅教师可查看学情");

        List<Map<String, Object>> students = jdbc.queryForList("""
                SELECT u.uid, u.account, u.name,
                       COUNT(r.slug)                        AS course_count,
                       COALESCE(SUM(r.seconds),0)           AS seconds,
                       COALESCE(SUM(r.visits),0)            AS visits,
                       MAX(r.last_at)                       AS last_at
                FROM class_members m
                JOIN users u ON u.uid = m.student_uid
                LEFT JOIN records r ON r.uid = u.uid
                WHERE m.class_id IN (SELECT id FROM classes WHERE teacher_uid=?)
                GROUP BY u.uid, u.account, u.name
                ORDER BY seconds DESC
                """, uid);

        List<Map<String, Object>> courses = jdbc.queryForList("""
                SELECT r.slug, MAX(r.title) AS title,
                       COUNT(DISTINCT r.uid)             AS learners,
                       SUM(r.visits)                     AS visits,
                       COALESCE(SUM(r.seconds),0)        AS seconds,
                       MAX(r.last_at)                    AS last_at
                FROM records r
                WHERE r.uid IN (
                    SELECT m.student_uid FROM class_members m
                    WHERE m.class_id IN (SELECT id FROM classes WHERE teacher_uid=?)
                )
                GROUP BY r.slug
                ORDER BY seconds DESC
                """, uid);

        List<Map<String, Object>> sList = new ArrayList<>();
        for (Map<String, Object> r : students) {
            Map<String, Object> m = new HashMap<>();
            m.put("uid", ((Number) r.get("uid")).longValue());
            m.put("account", r.get("account"));
            m.put("name", r.get("name"));
            m.put("courseCount", ((Number) r.get("course_count")).intValue());
            m.put("visits", ((Number) r.get("visits")).intValue());
            m.put("seconds", ((Number) r.get("seconds")).longValue());
            Object last = r.get("last_at");
            m.put("lastAt", last == null ? 0 : ((Number) last).longValue());
            sList.add(m);
        }
        List<Map<String, Object>> cList = new ArrayList<>();
        for (Map<String, Object> r : courses) {
            Map<String, Object> m = new HashMap<>();
            m.put("slug", r.get("slug"));
            m.put("title", r.get("title"));
            m.put("learners", ((Number) r.get("learners")).intValue());
            m.put("visits", ((Number) r.get("visits")).intValue());
            m.put("seconds", ((Number) r.get("seconds")).longValue());
            Object last = r.get("last_at");
            m.put("lastAt", last == null ? 0 : ((Number) last).longValue());
            cList.add(m);
        }

        Map<String, Object> resp = new HashMap<>();
        resp.put("students", sList);
        resp.put("courses", cList);
        return resp;
    }
}
