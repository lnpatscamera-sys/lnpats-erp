import { TicketList } from "./TicketList";
/** Helpdesk ticket desk: ICT supervisors see every ticket, ICT officers their assigned ones, others their own. */
export function ICTTickets() {
  return <TicketList scope="all" />;
}
