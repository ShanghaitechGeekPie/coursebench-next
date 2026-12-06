"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import Container from "@mui/material/Container";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import useSWRInfinite from "swr/infinite";

import { fetcher } from "@/lib/fetcher";
import { UserCommentCard } from "@/components/user";
import EmptyState from "@/components/layout/EmptyState";
import type { ApiResponse, Comment } from "@/types";
import Storefront from "./Storefront";

interface FeedPage {
  page_count: number;
  has_more: boolean;
  comments: Comment[];
}

interface FeedClientProps {
  firstPage: FeedPage;
}

export default function FeedClient({ firstPage }: FeedClientProps) {
  const result = useSWRInfinite<ApiResponse<FeedPage>>(
    (pageIndex, previousPageData) => {
      if (pageIndex === 0) return `/v1/comment/recent/1`;
      if (previousPageData && !previousPageData.data?.has_more) return null;
      return `/v1/comment/recent/${pageIndex + 1}`;
    },
    fetcher,
    {
      revalidateFirstPage: false,
      fallbackData: [{ error: false, data: firstPage }],
    },
  );

  const { size, setSize } = result;
  const comments = result.data?.flatMap((page) => page.data?.comments ?? []) ?? [];
  const isLoadingMore = result.isLoading || (size > 0 && result.data && typeof result.data[size - 1] === "undefined");
  const hasMore = result.data ? (result.data[result.data.length - 1]?.data?.has_more ?? false) : true;

  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && hasMore && !isLoadingMore) {
          setSize(size + 1);
        }
      },
      { rootMargin: "1000px" },
    );
    observer.observe(el);

    return () => observer.disconnect();
  }, [hasMore, isLoadingMore, size, setSize]);

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Box
        sx={{
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 2,
          mb: 2,
        }}
      >
        <Box>
          <Typography sx={{ fontWeight: 700 }} variant="h5" >
            漫游
          </Typography>
          <Typography variant="body2" color="text.secondary">
            先刷后选 · 看看大家最近怎么说
          </Typography>
        </Box>
        <Button component={Link} href="/courses" size="small" variant="outlined">
          搜索课程
        </Button>
      </Box>

      <Storefront comments={comments} />

      <Box sx={{ maxWidth: 760, mx: "auto" }}>
        <Typography variant="h6"  sx={{ fontWeight: 700, mb: 2 }}>
          实时课评
        </Typography>

        {comments.length === 0 ? (
          <EmptyState message="还没有人开始漫游，去搜索课程看看吧" />
        ) : (
          <>
            {comments.map((comment) => (
              <UserCommentCard key={comment.id} comment={comment} />
            ))}

            {isLoadingMore && (
              <Box sx={{ display: "flex", justifyContent: "center", py: 3 }}>
                <CircularProgress size={24} />
              </Box>
            )}

            {hasMore && <div ref={sentinelRef} style={{ height: 1 }} />}

            {!hasMore && comments.length > 0 && (
              <Typography
                variant="body2"
                color="text.secondary"
                
                sx={{ textAlign: "center", py: 3 }}
              >
                已加载全部评价
              </Typography>
            )}
          </>
        )}
      </Box>
    </Container>
  );
}
