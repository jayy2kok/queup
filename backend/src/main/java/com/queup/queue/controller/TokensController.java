package com.queup.queue.controller;

import com.queup.api.TokensApi;
import com.queup.api.model.QueueToken;
import com.queup.config.security.BusinessPrincipal;
import com.queup.config.security.CustomerPrincipal;
import com.queup.config.security.Principals;
import com.queup.queue.service.CustomerGuard;
import com.queup.queue.service.TokenService;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/** Staff and customer token lifecycle operations (contract tag {@code tokens}). */
@RestController
public class TokensController implements TokensApi {

  private final TokenService tokenService;

  /** Creates the controller with its token service. */
  public TokensController(TokenService tokenService) {
    this.tokenService = tokenService;
  }

  /** Reads a token with its live position; customers may read their own, staff their queue's. */
  @Override
  @GetMapping(path = "/tokens/{tokenId}", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> getToken(@PathVariable("tokenId") UUID tokenId) {
    CustomerPrincipal customer = Principals.currentCustomer();
    if (customer != null) {
      return ResponseEntity.ok(tokenService.getToken(tokenId, customer.phone(), null));
    }
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(tokenService.getToken(tokenId, null, business.id()));
  }

  /** Cancels the caller's own WAITING token. */
  @Override
  @PostMapping(path = "/tokens/{tokenId}/leave", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> leaveQueue(@PathVariable("tokenId") UUID tokenId) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    return ResponseEntity.ok(tokenService.leaveQueue(tokenId, customer.phone()));
  }

  /** Re-joins after being skipped with a fresh WAITING token. */
  @Override
  @PostMapping(path = "/tokens/{tokenId}/rejoin", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> rejoinQueue(@PathVariable("tokenId") UUID tokenId) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    QueueToken token =
        tokenService.rejoinQueue(tokenId, customer.phone(), customer.displayName());
    return ResponseEntity.status(HttpStatus.CREATED).body(token);
  }

  /** Moves a CALLED token to SERVING (staff). */
  @Override
  @PostMapping(path = "/tokens/{tokenId}/serve", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> serveToken(@PathVariable("tokenId") UUID tokenId) {
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(tokenService.serveToken(tokenId, business.id()));
  }

  /** Marks a CALLED token as a no-show (staff). */
  @Override
  @PostMapping(path = "/tokens/{tokenId}/skip", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> skipToken(@PathVariable("tokenId") UUID tokenId) {
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(tokenService.skipToken(tokenId, business.id()));
  }

  /** Recalls a SKIPPED token back to CALLED (staff). */
  @Override
  @PostMapping(path = "/tokens/{tokenId}/recall", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> recallToken(@PathVariable("tokenId") UUID tokenId) {
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(tokenService.recallToken(tokenId, business.id()));
  }

  /** Completes a SERVING token (staff). */
  @Override
  @PostMapping(path = "/tokens/{tokenId}/complete", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<QueueToken> completeToken(@PathVariable("tokenId") UUID tokenId) {
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(tokenService.completeToken(tokenId, business.id()));
  }
}
