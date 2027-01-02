"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import AppBar from "@mui/material/AppBar";
import Toolbar from "@mui/material/Toolbar";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Box from "@mui/material/Box";
import useMediaQuery from "@mui/material/useMediaQuery";
import { useTheme } from "@mui/material/styles";
import MenuIcon from "@mui/icons-material/Menu";
import PersonIcon from "@mui/icons-material/Person";
import LogoutIcon from "@mui/icons-material/Logout";
import SettingsIcon from "@mui/icons-material/Settings";

import { useAuth, useAuthDispatch } from "@/contexts/AuthContext";
import { useSnackbar } from "@/contexts/SnackbarContext";
import api from "@/lib/api";
import { clearPreset } from "@/lib/cookies";
import LoginDialog from "@/components/user/LoginDialog";
import RegisterDialog from "@/components/user/RegisterDialog";
import UserAvatar from "@/components/user/UserAvatar";
import ThemeToggle from "@/components/ThemeToggle";
import MobileDrawer from "./MobileDrawer";
import CourseSearchBar from "./CourseSearchBar";
import Logo from "../Logo";
import {
  Collapse,
  Divider,
  Fab,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Slide,
  Tab,
  Tabs,
  useScrollTrigger,
} from "@mui/material";
import React from "react";
import { ArrowUpward, Feedback } from "@mui/icons-material";

const navLinks = [
  { label: "全部课程", href: "/" },
  { label: "最近评价", href: "/recent" },
  // { label: "赏金排名", href: "/ranking" },
  { label: "关于我们", href: "/about" },
] as const;

const SCROLL_ELEVATION_DISTANCE = 36;

function BackToTop(props: { ref: React.Ref<React.ReactElement> }) {
  const trigger = useScrollTrigger({
    disableHysteresis: true,
    threshold: 20,
  });

  return (
    <Slide in={trigger} direction="up">
      <Fab
        variant="extended"
        size="small"
        color="primary"
        sx={{
          position: "fixed",
          bottom: "20px",
          left: "50%",
          translate: "-50%",
        }}
      >
        <ArrowUpward sx={{ mr: 0.2 }} />
        返回顶部
      </Fab>
    </Slide>
  );
}

export default function Header() {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const pathname = usePathname();

  const { isLogin, userProfile } = useAuth();
  const authDispatch = useAuthDispatch();
  const showSnackbar = useSnackbar();
  const AppBarRef = useRef<HTMLDivElement | null>(null);

  // Smoothly interpolate AppBar elevation shadow over the first 36px of scroll
  useEffect(() => {
    const el = AppBarRef.current;
    if (!el) return;

    let rafId: number | null = null;
    const applyScrollElevation = () => {
      rafId = null;
      const p = Math.min(
        1,
        Math.max(0, window.scrollY / SCROLL_ELEVATION_DISTANCE),
      );
      el.style.setProperty("--header-shadow-1", (0.2 * p).toFixed(4));
      el.style.setProperty("--header-shadow-2", (0.14 * p).toFixed(4));
      el.style.setProperty("--header-shadow-3", (0.12 * p).toFixed(4));
      el.style.setProperty("--header-border-a", (0.08 * (1 - p)).toFixed(4));
      el.style.setProperty("--header-dark-tint", (0.07 * p).toFixed(4));
    };

    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(applyScrollElevation);
      }
    };

    applyScrollElevation();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Menu state
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);

  const handleUserMenuOpen = useCallback(
    (e: React.MouseEvent<HTMLElement>) => setAnchorEl(e.currentTarget),
    [],
  );
  const handleUserMenuClose = useCallback(() => setAnchorEl(null), []);

  const handleLogout = useCallback(async () => {
    try {
      await api.post("/v1/user/logout");
    } catch {
      // Ignore
    }
    authDispatch({ type: "LOGOUT" });
    clearPreset();
    handleUserMenuClose();
    showSnackbar("已退出登录", "success");
  }, [authDispatch, handleUserMenuClose, showSnackbar]);

  return (
    <>
      <AppBar
        position="sticky"
        color="default"
        elevation={0}
        enableColorOnDark
        ref={AppBarRef}
        sx={{
          boxShadow: (t) =>
            t.palette.mode === "dark"
              ? "inset 0 0 0 9999px rgba(255, 255, 255, var(--header-dark-tint, 0)), 0px 2px 4px -1px rgba(0, 0, 0, var(--header-shadow-1, 0)), 0px 4px 5px 0px rgba(0, 0, 0, var(--header-shadow-2, 0)), 0px 1px 10px 0px rgba(0, 0, 0, var(--header-shadow-3, 0))"
              : "0px 2px 4px -1px rgba(0, 0, 0, var(--header-shadow-1, 0)), 0px 4px 5px 0px rgba(0, 0, 0, var(--header-shadow-2, 0)), 0px 1px 10px 0px rgba(0, 0, 0, var(--header-shadow-3, 0))",
          borderBottom: "1px solid",
          borderBottomColor: (t) =>
            t.palette.mode === "dark"
              ? "rgba(255, 255, 255, var(--header-border-a, 0.08))"
              : "rgba(0, 0, 0, var(--header-border-a, 0.08))",
          transition: (t) =>
            t.transitions.create(["box-shadow", "border-color"], {
              duration: 120,
              easing: t.transitions.easing.easeOut,
            }),
        }}
      >
          <Toolbar className="max-w-7xl w-full mx-auto">
            {/* Mobile menu button */}
            <Collapse in={isMobile} orientation="horizontal">
              <IconButton
                edge="start"
                onClick={() => setDrawerOpen(true)}
                sx={{ mr: 1 }}
              >
                <MenuIcon />
              </IconButton>
            </Collapse>

            {/* Logo */}
            <Link href="/" className="no-underline flex items-center mr-4">
              <Logo sx={{ width: 130 }}  />
            </Link>

            {/* Desktop nav links */}
            {!isMobile && (
              <Tabs
                value={
                  navLinks.some((link) => link.href === pathname)
                    ? pathname
                    : false
                }
                variant="scrollable"
                scrollButtons="auto"
                aria-label="navigation tabs"
              >
                {navLinks.map((link) => (
                  <Tab
                    key={link.href}
                    label={link.label}
                    value={link.href}
                    component={Link}
                    href={link.href}
                  />
                ))}
              </Tabs>
            )}

            <Box sx={{ flexGrow: 1 }} />

            {/* <Collapse in={!isMobile} orientation="horizontal"> */}
            <Box sx={{ display: "flex", gap: 1, marginX: 1 }}>
              {/* Theme toggle */}
              <ThemeToggle />
            </Box>
            {/* </Collapse> */}

            {/* Auth buttons / User menu */}
            {isLogin && userProfile ? (
              <>
                <IconButton onClick={handleUserMenuOpen} size="small">
                  <UserAvatar userProfile={userProfile} size={32} />
                </IconButton>
                <Menu
                  anchorEl={anchorEl}
                  open={Boolean(anchorEl)}
                  onClose={handleUserMenuClose}
                  transformOrigin={{ horizontal: "right", vertical: "top" }}
                  anchorOrigin={{ horizontal: "right", vertical: "bottom" }}
                  slotProps={{
                    paper: {
                      elevation: 0,
                      sx: {
                        overflow: "visible",
                        filter: "drop-shadow(0px 2px 8px rgba(0,0,0,0.32))",
                        mt: 1.5,
                        "& .MuiAvatar-root": {
                          width: 32,
                          height: 32,
                          ml: -0.5,
                          mr: 1,
                        },
                        "&::before": {
                          content: '""',
                          display: "block",
                          position: "absolute",
                          top: 0,
                          right: 14,
                          width: 10,
                          height: 10,
                          bgcolor: "background.paper",
                          transform: "translateY(-50%) rotate(45deg)",
                          zIndex: 0,
                        },
                      },
                    },
                  }}
                >
                  <Box
                    sx={{
                      px: 5,
                      width: "100%",
                      height: "5rem",
                      display: "flex",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 1,
                    }}
                  >
                    <UserAvatar
                      userProfile={userProfile}
                      size={48}
                      sx={{
                        width: "48px !important",
                        height: "48px !important",
                        mr: "0 !important",
                      }}
                    />
                    <Box sx={{ display: "flex", flexDirection: "column" }}>
                      <Typography>
                        <b>{userProfile.nickname}</b>{" "}
                        {userProfile.realname && `(${userProfile.realname})`}
                      </Typography>
                      <Typography variant="caption" color="textSecondary">
                        {userProfile.email}
                      </Typography>
                    </Box>
                  </Box>

                  <Divider sx={{ my: 0.5 }} />

                  <MenuItem
                    component={Link}
                    href={`/user/${userProfile.id}`}
                    onClick={handleUserMenuClose}
                  >
                    <PersonIcon sx={{ mr: 1 }} fontSize="small" />
                    个人主页
                  </MenuItem>
                  {/* <MenuItem onClick={handleUserMenuClose}>
                    <SettingsIcon sx={{ mr: 1 }} fontSize="small" />
                    设置
                  </MenuItem> */}
                  <MenuItem
                    component={Link}
                    href="https://github.com/ShanghaitechGeekPie/coursebench_official/issues"
                  >
                    <Feedback sx={{ mr: 1 }} fontSize="small" />
                    反馈 (Github)
                  </MenuItem>
                  <MenuItem onClick={handleLogout}>
                    <LogoutIcon sx={{ mr: 1 }} fontSize="small" />
                    退出登录
                  </MenuItem>
                  <Divider sx={{ my: 0.5 }} />
                  <Box
                    sx={{
                      px: 5,
                      width: "100%",
                      height: "2rem",
                      display: "flex",
                      justifyContent: "center",
                      alignItems: "center",
                      gap: 1,
                    }}
                  >
                    <Typography variant="caption">
                      <Link href="/terms-of-service">用户协议</Link>
                      <b>{" · "}</b>
                      <Link href="/privacy-policy">隐私政策</Link>
                    </Typography>
                  </Box>
                </Menu>
              </>
            ) : (
              <Box sx={{ display: { xs: "none", sm: "flex" }, gap: 1 }}>
                <Button
                  variant="contained"
                  disableElevation
                  size="small"
                  onClick={() => setLoginOpen(true)}
                >
                  登录
                </Button>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={() => setRegisterOpen(true)}
                >
                  注册
                </Button>
              </Box>
            )}
          </Toolbar>

          <Collapse in={pathname === "/"}>
            <Box className="flex w-full justify-center items-center mb-2 px-5">
              <CourseSearchBar enabled={pathname === "/"} />
            </Box>
          </Collapse>
      </AppBar>

      {/* <BackToTop ref={AppBarRef} /> */}

      {/* Dialogs */}
      <LoginDialog
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSwitchToRegister={() => {
          setLoginOpen(false);
          setRegisterOpen(true);
        }}
      />
      <RegisterDialog
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        onSwitchToLogin={() => {
          setRegisterOpen(false);
          setLoginOpen(true);
        }}
      />

      {/* Mobile drawer */}
      <MobileDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
      >
        <List>
          {navLinks.map((link) => (
            <ListItem key={link.href} disablePadding>
              <ListItemButton
                component={Link}
                href={link.href}
                selected={pathname === link.href}
                onClick={() => setDrawerOpen(false)}
              >
                <ListItemText primary={link.label} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
        {(!isLogin || !userProfile) && (
          <>
            <Divider />
            <List>
              <ListItem disablePadding>
                <ListItemButton
                  onClick={() => {
                    setDrawerOpen(false);
                    setLoginOpen(true);
                  }}
                >
                  <ListItemText primary="登录" />
                </ListItemButton>
              </ListItem>
              <ListItem disablePadding>
                <ListItemButton
                  onClick={() => {
                    setDrawerOpen(false);
                    setRegisterOpen(true);
                  }}
                >
                  <ListItemText primary="注册" />
                </ListItemButton>
              </ListItem>
            </List>
          </>
        )}
      </MobileDrawer>
    </>
  );
}
