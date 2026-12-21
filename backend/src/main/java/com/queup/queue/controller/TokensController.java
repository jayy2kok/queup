package com.queup.queue.controller;

import com.queup.api.TokensApi;
import com.queup.api.model.CreateSwapRequest;
import com.queup.api.model.QueueToken;
import com.queup.api.model.SwapAcceptResponse;
import com.queup.api.model.SwapOffer;
import com.queup.api.model.SwapOption;
import com.queup.api.model.SwapRequest;
import com.queup.config.security.BusinessPrincipal;
import com.queup.config.security.CustomerPrincipal;
import com.queup.config.security.Principals;
import com.queup.queue.service.CustomerGuard;
import com.queup.queue.service.TokenService;
import com.queup.queue.service.TokenSwapService;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Staff and customer token lifecycle operations (contract tag {@code tokens}). */
@RestController
public class TokensController implements TokensApi {

  private final TokenService tokenService;
  private final TokenSwapService tokenSwapService;

  /** Creates the controller with its token and swap services. */
  public TokensController(TokenService tokenService, TokenSwapService tokenSwapService) {
    this.tokenService = tokenService;
    this.tokenSwapService = tokenSwapService;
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

  /** Lists the caller's active queue tokens across every business and queue, newest first. */
  @Override
  @GetMapping(path = "/tokens/me", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<List<QueueToken>> getMyTokens() {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    return ResponseEntity.ok(tokenService.getMyActiveTokens(customer.phone()));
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

  /** Lists the eligible swap partners strictly behind the caller's token (customer). */
  @Override
  @GetMapping(path = "/tokens/{tokenId}/swap-options", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<List<SwapOption>> getSwapOptions(
      @PathVariable("tokenId") UUID tokenId) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    return ResponseEntity.ok(
        tokenSwapService.getSwapOptions(tokenId, customer.phone()));
  }

  /** Creates a PENDING swap offer to a strictly-behind target (customer, requester side). */
  @Override
  @PostMapping(
      path = "/tokens/{tokenId}/swap-requests",
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<SwapRequest> requestSwap(
      @PathVariable("tokenId") UUID tokenId,
      @RequestBody CreateSwapRequest createSwapRequest) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    return ResponseEntity.status(HttpStatus.CREATED)
        .body(tokenSwapService.requestSwap(tokenId, customer.phone(), createSwapRequest));
  }

  /** Reads the caller's active outgoing swap request; 204 when none. */
  @Override
  @GetMapping(path = "/tokens/{tokenId}/swap-request", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<SwapRequest> getSwapRequest(@PathVariable("tokenId") UUID tokenId) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    Optional<SwapRequest> request = tokenSwapService.getSwapRequest(tokenId, customer.phone());
    return request.map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
  }

  /** Lists the caller's incoming pending swap offers, newest first (customer, target side). */
  @Override
  @GetMapping(path = "/tokens/{tokenId}/swap-offers", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<List<SwapOffer>> getSwapOffers(@PathVariable("tokenId") UUID tokenId) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    return ResponseEntity.ok(tokenSwapService.getSwapOffers(tokenId, customer.phone()));
  }

  /**
   * Accepts an incoming swap offer and exchanges both tokens' positions (customer, target side).
   */
  @Override
  @PostMapping(
      path = "/tokens/{tokenId}/swap-requests/{requestId}/accept",
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<SwapAcceptResponse> acceptSwap(
      @PathVariable("tokenId") UUID tokenId, @PathVariable("requestId") UUID requestId) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    return ResponseEntity.ok(tokenSwapService.acceptSwap(tokenId, customer.phone(), requestId));
  }

  /** Declines an incoming swap offer; the queue is unchanged (customer, target side). */
  @Override
  @PostMapping(
      path = "/tokens/{tokenId}/swap-requests/{requestId}/decline",
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<SwapRequest> declineSwap(
      @PathVariable("tokenId") UUID tokenId, @PathVariable("requestId") UUID requestId) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    return ResponseEntity.ok(tokenSwapService.declineSwap(tokenId, customer.phone(), requestId));
  }

  /** Cancels the caller's own pending outgoing swap offer (customer, requester side). */
  @Override
  @PostMapping(
      path = "/tokens/{tokenId}/swap-requests/{requestId}/cancel",
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<SwapRequest> cancelSwap(
      @PathVariable("tokenId") UUID tokenId, @PathVariable("requestId") UUID requestId) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    return ResponseEntity.ok(tokenSwapService.cancelSwap(tokenId, customer.phone(), requestId));
  }
}
