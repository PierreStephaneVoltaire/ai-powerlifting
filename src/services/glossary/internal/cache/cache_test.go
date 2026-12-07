package cache

import (
	"context"
	"testing"

	"github.com/alicebob/miniredis/v2"
	"github.com/redis/go-redis/v9"
)

func newValkey(t *testing.T) (Valkey, *miniredis.Miniredis) {
	server := miniredis.RunT(t)
	return Valkey{Client: redis.NewClient(&redis.Options{Addr: server.Addr()})}, server
}

func TestInvalidateCatalogSweepsAnalysisKeysAndBumpsEveryVersion(t *testing.T) {
	valkey, server := newValkey(t)
	server.Set("pl:analysis:a1:section:x", "{}")
	server.Set("pl:analysis:a2:section:y", "{}")
	server.Set("pl:analysis-version:a1", "3")
	server.Set("pl:analysis-version:a2", "9")
	server.Set("pl:analysis-build", "b1")
	valkey.InvalidateCatalog(context.Background())
	if server.Exists("pl:analysis:a1:section:x") || server.Exists("pl:analysis:a2:section:y") {
		t.Fatal("analysis keys survived")
	}
	if !server.Exists("pl:analysis-build") {
		t.Fatal("build marker swept")
	}
	if a1, _ := server.Get("pl:analysis-version:a1"); a1 != "4" {
		t.Fatalf("a1 version %q", a1)
	}
	if a2, _ := server.Get("pl:analysis-version:a2"); a2 != "10" {
		t.Fatalf("a2 version %q", a2)
	}
}

func TestInvalidateAllGlossariesClearsEveryAthlete(t *testing.T) {
	valkey, server := newValkey(t)
	for _, athlete := range []string{"a1", "a2"} {
		item := "pl:cache:" + athlete + ":item:u"
		server.Set(item, "{}")
		server.Set("pl:cache:"+athlete+":idx:u", "x")
		server.SAdd("pl:cache:"+athlete+":domain:glossary", item)
	}
	server.Set("pl:cache:a1:item:keep", "{}")
	valkey.InvalidateAllGlossaries(context.Background())
	for _, athlete := range []string{"a1", "a2"} {
		if server.Exists("pl:cache:"+athlete+":item:u") || server.Exists("pl:cache:"+athlete+":idx:u") || server.Exists("pl:cache:"+athlete+":domain:glossary") {
			t.Fatalf("%s cache survived", athlete)
		}
	}
	if !server.Exists("pl:cache:a1:item:keep") {
		t.Fatal("unrelated cache dropped")
	}
}
