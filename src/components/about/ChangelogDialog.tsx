"use client";

import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Chip from "@mui/material/Chip";
import Divider from "@mui/material/Divider";
import MuiLink from "@mui/material/Link";
import useMediaQuery from "@mui/material/useMediaQuery";
import { alpha, useTheme } from "@mui/material/styles";

import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import OpenInNewRoundedIcon from "@mui/icons-material/OpenInNewRounded";

import Logo from "@/components/Logo";
import MarkdownRenderer from "@/components/mdx/MarkdownRenderer";
import type { ChangelogEntry } from "@/lib/changelog";

interface ChangelogDialogProps {
  open: boolean;
  onClose: () => void;
  entries: ChangelogEntry[];
  currentVersion: string;
}

export default function ChangelogDialog({
  open,
  onClose,
  entries,
  currentVersion,
}: ChangelogDialogProps) {
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";
  const fullScreen = useMediaQuery(theme.breakpoints.down("sm"));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      fullScreen={fullScreen}
      scroll="paper"
    >
      <DialogTitle
        sx={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 2,
          pb: 1.5,
        }}
      >
        <Box>
          <Logo sx={{ width: 96, mb: 0.5 }} href={null} />
          <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
            <Typography variant="h6" component="span" sx={{ fontWeight: 700 }}>
              更新日志
            </Typography>
            <Chip
              size="small"
              color="primary"
              variant="outlined"
              label={`当前 v${currentVersion}`}
              sx={{
                height: 22,
                fontSize: "0.72rem",
                fontFamily: "var(--font-mono), monospace",
                fontWeight: 700,
              }}
            />
          </Stack>
        </Box>
        <IconButton
          onClick={onClose}
          aria-label="关闭更新日志"
          size="small"
          sx={{ mt: 0.25 }}
        >
          <CloseRoundedIcon />
        </IconButton>
      </DialogTitle>

      <DialogContent dividers sx={{ px: { xs: 2.5, sm: 3 }, py: 2.5 }}>
        {entries.length === 0 ? (
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ py: 4, textAlign: "center" }}
          >
            暂无更新日志记录。
          </Typography>
        ) : (
          <Stack divider={<Divider flexItem />} spacing={3.5}>
            {entries.map((entry) => (
              <Box key={entry.version}>
                <Stack
                  direction="row"
                  spacing={1}
                  sx={{
                    justifyContent: "space-between",
                    alignItems: "center",
                    mb: 1,
                  }}
                >
                  <Chip
                    size="small"
                    label={`v${entry.version}`}
                    sx={{
                      fontFamily: "var(--font-mono), monospace",
                      fontWeight: 800,
                      height: 24,
                      bgcolor: alpha(
                        theme.palette.primary.main,
                        isDark ? 0.2 : 0.1,
                      ),
                      color: "primary.main",
                    }}
                  />

                  {entry.date && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{
                        fontFamily: "var(--font-mono), monospace",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {entry.date}
                    </Typography>
                  )}
                </Stack>

                <Typography variant="h6" sx={{ fontWeight: 700, mb: 1.5 }}>
                  {entry.title}
                </Typography>

                <MarkdownRenderer content={entry.content} />
              </Box>
            ))}
          </Stack>
        )}
      </DialogContent>

      <DialogActions
        sx={{
          px: 3,
          py: 1.75,
          justifyContent: "space-between",
        }}
      >
        <MuiLink
          href="https://github.com/ShanghaitechGeekPie/coursebench-next/releases"
          target="_blank"
          rel="noopener noreferrer"
          underline="hover"
          variant="caption"
          color="text.secondary"
          sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}
        >
          在 GitHub Releases 查看
          <OpenInNewRoundedIcon sx={{ fontSize: 13 }} />
        </MuiLink>
        <Button variant="contained" disableElevation onClick={onClose}>
          关闭
        </Button>
      </DialogActions>
    </Dialog>
  );
}
