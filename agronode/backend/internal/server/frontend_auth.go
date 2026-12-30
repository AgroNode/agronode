package server

import (
	stdcontext "context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"agronode/backend/internal/auth"
	"agronode/backend/internal/handlers"
	"agronode/backend/internal/models"
	"agronode/backend/internal/services"
	"agronode/backend/internal/tenancy"
	"github.com/gin-gonic/gin"
)

// activeAccountMiddleware rejects sessions of accounts that were deleted, moved, demoted or given a new password.
func activeAccountMiddleware(validator handlers.AccountValidator, logger *slog.Logger) gin.HandlerFunc {
	return func(context *gin.Context) {
		if err := validator.ValidateSubscriberAccess(context.Request.Context()); err != nil {
			if errors.Is(err, services.ErrSessionRevoked) {
				context.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
				return
			}
			logger.Error("account check failed", "error", err)
			context.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": "failed to verify session"})
			return
		}
		context.Next()
	}
}

func sessionAuthMiddleware(sessionSecret string) gin.HandlerFunc {
	return func(context *gin.Context) {
		claims, err := validateSessionFromRequest(context.Request, sessionSecret)
		if err != nil {
			context.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "unauthorized"})
			return
		}

		requestContext := tenancy.WithUserRole(context.Request.Context(), claims.Role)
		requestContext = tenancy.WithAccount(requestContext, tenancy.Account{
			Email: claims.Email, OrganizationID: claims.OrganizationID, Role: claims.Role, PasswordVersion: claims.PasswordVersion,
		})
		if claims.Role != models.UserRoleAdmin {
			requestContext = tenancy.WithOrganizationID(requestContext, claims.OrganizationID)
		}
		if context.Request.URL.Path == "/ws/telemetry" || context.Request.URL.Path == "/ws/devices" {
			var cancel func()
			requestContext, cancel = stdcontext.WithDeadline(requestContext, time.Unix(claims.ExpiresAt+1, 0))
			defer cancel()
		}

		context.Request = context.Request.WithContext(requestContext)
		context.Set("sessionEmail", claims.Email)
		context.Next()
	}
}

func validateSessionFromRequest(request *http.Request, sessionSecret string) (auth.SessionClaims, error) {
	token := extractSessionToken(request)
	if token == "" {
		return auth.SessionClaims{}, auth.ErrInvalidToken
	}

	return auth.ValidateSessionToken(sessionSecret, token, time.Now().UTC())
}

func extractSessionToken(request *http.Request) string {
	authorizationHeader := strings.TrimSpace(request.Header.Get("Authorization"))
	if authorizationHeader != "" {
		const bearerPrefix = "Bearer "
		if strings.HasPrefix(authorizationHeader, bearerPrefix) {
			return strings.TrimSpace(strings.TrimPrefix(authorizationHeader, bearerPrefix))
		}
	}

	if token := strings.TrimSpace(request.URL.Query().Get("token")); token != "" {
		return token
	}

	if token := strings.TrimSpace(request.Header.Get("X-Frontend-Token")); token != "" {
		return token
	}

	return ""
}
