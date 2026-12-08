package com.qixue.lab.config;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** 根路径转发到 index.html（自定义 ResourceHandler 不参与欢迎页解析）。 */
@Controller
public class HomeController {

    @GetMapping("/")
    public String home() {
        return "forward:/index.html";
    }
}
