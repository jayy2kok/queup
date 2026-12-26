package com.queup.notification.repository;

import com.queup.notification.entity.PushSubscription;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

/** Data access for {@link PushSubscription}. */
public interface PushSubscriptionRepository extends JpaRepository<PushSubscription, UUID> {

  /** Finds a subscription by its unique push endpoint URL. */
  Optional<PushSubscription> findByEndpoint(String endpoint);

  /** Lists every active push subscription belonging to a customer's verified phone. */
  @Query("select s from PushSubscription s join s.customer c where c.phone = :phone")
  List<PushSubscription> findAllByCustomerPhone(@Param("phone") String phone);

  /** Removes a subscription owned by the given customer. */
  @Transactional
  void deleteByEndpointAndCustomerId(String endpoint, UUID customerId);

  /** Removes a subscription globally (used when a push service reports 404/410 Gone). */
  @Transactional
  void deleteByEndpoint(String endpoint);
}
