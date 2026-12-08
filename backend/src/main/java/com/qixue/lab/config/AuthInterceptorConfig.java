package com.qixue.lab.config;

import com.qixue.lab.AuthService;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

/**
 * 会话鉴权：除 /api/auth/** 与 /api/health 外，所有 /api 接口需要 Authorization: Bearer <token>。
 */
@Configuration
public class AuthInterceptorConfig implements WebMvcConfigurer {

    private final AuthService authService;

    public AuthInterceptorConfig(AuthService authService) {
        this.authService = authService;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws Exception {
                String auth = request.getHeader("Authorization");
                Long uid = null;
                if (auth != null && auth.startsWith("Bearer ")) {
                    uid = authService.uidOfToken(auth.substring(7).trim());
                }
                if (uid == null) {
                    response.setStatus(401);
                    response.setContentType("application/json;charset=UTF-8");
                    response.getWriter().write("{\"error\":\"未登录或会话已过期\"}");
                    return false;
                }
                request.setAttribute("uid", uid);
                return true;
            }
        }).addPathPatterns("/api/**")
          .excludePathPatterns("/api/auth/login", "/api/auth/register", "/api/health");
    }
}
