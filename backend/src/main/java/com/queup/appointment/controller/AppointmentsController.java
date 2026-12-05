package com.queup.appointment.controller;

import com.queup.api.AppointmentsApi;
import com.queup.api.model.Appointment;
import com.queup.api.model.AppointmentCheckInResponse;
import com.queup.api.model.AppointmentSlot;
import com.queup.api.model.BookAppointmentRequest;
import com.queup.appointment.service.AppointmentService;
import com.queup.config.security.BusinessPrincipal;
import com.queup.config.security.CustomerPrincipal;
import com.queup.config.security.Principals;
import com.queup.queue.service.CustomerGuard;
import jakarta.validation.Valid;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Appointment slot listing, booking, detail, and check-in (contract tag {@code appointments}). */
@RestController
public class AppointmentsController implements AppointmentsApi {

  private final AppointmentService appointmentService;

  /** Creates the controller with its appointment service. */
  public AppointmentsController(AppointmentService appointmentService) {
    this.appointmentService = appointmentService;
  }

  /** Lists the authenticated business's appointments for a UTC date (default today). */
  @Override
  @GetMapping(
      path = "/businesses/me/appointments",
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<List<Appointment>> listMyAppointments(
      @RequestParam(value = "date", required = false)
      @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(appointmentService.listMyAppointments(business.id(), date));
  }

  /** Public slot availability for a queue on a date. */
  @Override
  @GetMapping(
      path = "/businesses/{slug}/slots",
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<List<AppointmentSlot>> getAvailableSlots(
      @PathVariable("slug") String slug,
      @RequestParam("queueId") UUID queueId,
      @RequestParam("date") @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
    return ResponseEntity.ok(appointmentService.getAvailableSlots(slug, queueId, date));
  }

  /** Books a slot for the authenticated customer. */
  @Override
  @PostMapping(
      path = "/appointments",
      consumes = MediaType.APPLICATION_JSON_VALUE,
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<Appointment> bookAppointment(
      @Valid @RequestBody BookAppointmentRequest bookAppointmentRequest) {
    CustomerPrincipal customer = CustomerGuard.requireCustomer();
    Appointment appointment =
        appointmentService.bookAppointment(customer.phone(), bookAppointmentRequest);
    return ResponseEntity.status(HttpStatus.CREATED).body(appointment);
  }

  /** Reads a booking; the owning customer or the business may view it. */
  @Override
  @GetMapping(path = "/appointments/{id}", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<Appointment> getAppointment(@PathVariable("id") UUID id) {
    CustomerPrincipal customer = Principals.currentCustomer();
    if (customer != null) {
      return ResponseEntity.ok(
          appointmentService.getAppointment(id, customer.phone(), null));
    }
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(appointmentService.getAppointment(id, null, business.id()));
  }

  /** Checks a BOOKED appointment in and returns its new queue token. */
  @Override
  @PostMapping(
      path = "/appointments/{id}/check-in",
      produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<AppointmentCheckInResponse> checkInAppointment(
      @PathVariable("id") UUID id) {
    CustomerPrincipal customer = Principals.currentCustomer();
    if (customer != null) {
      return ResponseEntity.ok(appointmentService.checkIn(id, customer.phone(), null));
    }
    BusinessPrincipal business = Principals.business();
    return ResponseEntity.ok(appointmentService.checkIn(id, null, business.id()));
  }
}
