package report

func CachedReports(sessionBlock string, window map[string]any, sessions []any, access map[string]any) []string {
	if sessionBlock != "current" {
		return nil
	}
	if access != nil {
		allowed, _ := access["is_self"].(bool)
		switch permissions := access["permissions"].(type) {
		case []any:
			for _, p := range permissions {
				if p == "analytics:read" {
					allowed = true
				}
			}
		case []string:
			for _, p := range permissions {
				if p == "analytics:read" {
					allowed = true
				}
			}
		}
		if !allowed {
			return nil
		}
	}
	return []string{"analytics.correlation", "analytics.block_evaluation"}
}
